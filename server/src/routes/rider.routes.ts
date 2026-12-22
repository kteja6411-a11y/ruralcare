import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireRole } from '../middleware/rbac.js';
import { recordAudit, recordSafetyEvent } from '../services/audit.js';
import { verifyOtpHmac } from '../services/crypto.js';

export const riderRouter = Router();

const MAX_OTP_ATTEMPTS = 5;
const uuidSchema = z.string().uuid();

const confirmDeliverySchema = z.object({
  otp: z.string().trim().regex(/^\d{4}$/, '4-digit delivery OTP is required')
});

riderRouter.use(requireRole('rider'));

// Strictly returns ONLY approved/active orders assigned to this rider; NEVER exposes prescriptions or delivery OTP
riderRouter.get('/orders', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         o.id,
         o.order_number,
         o.status,
         o.delivery_address,
         o.delivery_phone,
         o.payment_method,
         o.payment_status,
         o.total_inr,
         o.otp_attempts,
         o.is_rx_on_hold,
         o.post_dispatch_hold,
         CASE
           WHEN o.is_rx_on_hold THEN 'Delivery paused: prescription update requires pharmacist review before handover.'
           ELSE NULL
         END AS hold_notice,
         o.dispatched_at,
         o.delivered_at,
         o.created_at,
         pat.full_name AS patient_name,
         (SELECT COALESCE(SUM(oi.quantity), 0)::int FROM order_items oi WHERE oi.order_id = o.id) AS packet_item_count
       FROM orders o
       INNER JOIN users pat ON pat.id = o.patient_user_id
       WHERE o.rider_user_id = $1
         AND (o.is_rx_on_hold = FALSE OR o.post_dispatch_hold = TRUE)
         AND o.status IN ('PHARMACIST_APPROVED', 'OUT_FOR_DELIVERY', 'DELIVERED')
       ORDER BY
         CASE o.status
           WHEN 'OUT_FOR_DELIVERY' THEN 0
           WHEN 'PHARMACIST_APPROVED' THEN 1
           ELSE 2
         END,
         o.created_at DESC`,
      [req.user!.id]
    );

    res.json({ orders: result.rows });
  } catch (err) {
    next(err);
  }
});

// Mark assigned pharmacist-approved order as OUT_FOR_DELIVERY (cannot skip steps)
riderRouter.post('/orders/:id/dispatch', async (req, res, next) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid order id' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderRes = await client.query<{
      id: string;
      status: string;
      rider_user_id: string | null;
      is_rx_on_hold: boolean;
    }>(
      'SELECT id, status, rider_user_id, is_rx_on_hold FROM orders WHERE id = $1 FOR UPDATE',
      [idCheck.data]
    );
    const order = orderRes.rows[0];
    if (!order) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (order.rider_user_id !== req.user!.id) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden: this order is not assigned to you' });
      return;
    }
    if (order.is_rx_on_hold) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Order is currently on hold due to prescription update' });
      return;
    }
    if (order.status !== 'PHARMACIST_APPROVED') {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: `Order cannot skip steps: dispatch requires PHARMACIST_APPROVED (current: ${order.status})`
      });
      return;
    }

    const updated = await client.query(
      `UPDATE orders
       SET status = 'OUT_FOR_DELIVERY', dispatched_at = NOW()
       WHERE id = $1
       RETURNING id, order_number, status, dispatched_at`,
      [order.id]
    );

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'rider',
      action: 'ORDER_OUT_FOR_DELIVERY',
      entityType: 'order',
      entityId: order.id
    });

    res.json({ order: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Confirm delivery by verifying patient's 4-digit OTP (attempt limited, single-use, cannot skip steps)
riderRouter.post('/orders/:id/confirm-delivery', async (req, res, next) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid order id' });
    return;
  }

  const parsed = confirmDeliverySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: '4-digit delivery OTP is required' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderRes = await client.query<{
      id: string;
      status: string;
      rider_user_id: string | null;
      is_rx_on_hold: boolean;
      otp_hmac: string;
      otp_attempts: number;
      otp_verified_at: Date | null;
      payment_method: string;
    }>(
      `SELECT id, status, rider_user_id, is_rx_on_hold, otp_hmac, otp_attempts, otp_verified_at, payment_method
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [idCheck.data]
    );
    const order = orderRes.rows[0];
    if (!order) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (order.rider_user_id !== req.user!.id) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden: this order is not assigned to you' });
      return;
    }
    if (order.otp_verified_at !== null || order.status === 'DELIVERED') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Delivery already confirmed; used OTP cannot be reused' });
      return;
    }
    if (order.is_rx_on_hold) {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: 'Delivery paused: prescription was corrected after dispatch. Awaiting pharmacist review.'
      });
      return;
    }
    if (order.status !== 'OUT_FOR_DELIVERY') {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: `Order cannot skip steps: OTP delivery confirmation requires OUT_FOR_DELIVERY (current: ${order.status})`
      });
      return;
    }
    if (order.otp_attempts >= MAX_OTP_ATTEMPTS) {
      await client.query('ROLLBACK');
      res.status(429).json({ error: 'Maximum OTP attempts reached. Delivery verification is locked.' });
      return;
    }

    const matches = verifyOtpHmac(parsed.data.otp, order.otp_hmac);
    if (!matches) {
      const nextAttempts = order.otp_attempts + 1;
      await client.query('UPDATE orders SET otp_attempts = $1 WHERE id = $2', [
        nextAttempts,
        order.id
      ]);
      await client.query('COMMIT');

      await recordSafetyEvent(req.user!.id, 'OTP_FAILED_ATTEMPT', {
        orderId: order.id,
        attemptNumber: nextAttempts
      });

      const remaining = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        res.status(429).json({
          error: 'Maximum OTP attempts reached. Delivery verification is locked.',
          attemptsRemaining: 0
        });
      } else {
        res.status(400).json({
          error: `Incorrect delivery OTP. ${remaining} attempt(s) remaining.`,
          attemptsRemaining: remaining
        });
      }
      return;
    }

    const updated = await client.query(
      `UPDATE orders
       SET
         status = 'DELIVERED',
         delivered_at = NOW(),
         otp_verified_at = NOW(),
         payment_status = CASE WHEN payment_method = 'COD' THEN 'COD_COLLECTED' ELSE payment_status END
       WHERE id = $1
       RETURNING id, order_number, status, payment_status, delivered_at`,
      [order.id]
    );

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'rider',
      action: 'ORDER_DELIVERED_OTP_CONFIRMED',
      entityType: 'order',
      entityId: order.id
    });

    res.json({ order: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Explicitly block arbitrary status skipping on rider endpoints
riderRouter.patch('/orders/:id/status', (_req, res) => {
  res.status(405).json({
    error: 'Use /dispatch and /confirm-delivery; order status cannot skip steps.'
  });
});
