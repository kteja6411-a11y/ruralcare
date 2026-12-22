import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireRole } from '../middleware/rbac.js';
import { recordAudit, recordSafetyEvent } from '../services/audit.js';
import { reissueLockedOrderOtp } from '../services/otpReissue.js';

export const pharmacistRouter = Router();

const uuidSchema = z.string().uuid();

const substituteSchema = z.object({
  orderItemId: z.string().uuid(),
  substituteMedicineId: z.string().uuid(),
  pharmacistConfirmed: z.literal(true, {
    errorMap: () => ({
      message: 'Pharmacist must explicitly confirm same active salt, strength, and dosage form'
    })
  }),
  reason: z.string().trim().min(3).max(300).optional()
});

const decisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  riderUserId: z.string().uuid().optional(),
  note: z.string().trim().max(400).optional()
});

const reviewHoldSchema = z.object({
  decision: z.enum(['CLEAR_FOR_DELIVERY', 'RECALL_REJECT']),
  note: z.string().trim().min(3, 'Review note is required').max(400)
});

const reissueOtpSchema = z.object({
  reason: z.string().trim().min(3, 'Reason is required').max(300)
});

pharmacistRouter.use(requireRole('pharmacist'));

pharmacistRouter.get('/riders', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, full_name, phone, preferred_language
       FROM users
       WHERE role = 'rider' AND is_active = TRUE
       ORDER BY created_at ASC`
    );
    res.json({ riders: result.rows });
  } catch (err) {
    next(err);
  }
});

pharmacistRouter.get('/orders', async (_req, res, next) => {
  try {
    const ordersRes = await pool.query(
      `SELECT
         o.id, o.order_number, o.patient_user_id, o.prescription_id, o.uploaded_rx_id,
         o.requires_pharmacist_approval, o.status, o.payment_method, o.payment_status,
         o.total_inr, o.delivery_address, o.delivery_phone, o.is_rx_on_hold, o.post_dispatch_hold,
         o.rx_hold_reason, o.rx_hold_reviewed_at, o.rx_hold_review_note,
         o.otp_attempts, o.otp_reissued_at, o.otp_reissue_reason,
         o.pharmacist_user_id, o.pharmacist_note, o.pharmacist_decided_at, o.rider_user_id,
         o.created_at,
         pat.full_name AS patient_name,
         rx.version AS rx_version,
         rx.is_latest AS rx_is_latest,
         rx.doctor_reg_snapshot AS rx_doctor_reg,
         (
           SELECT p2.id FROM prescriptions p2
           WHERE p2.consultation_id = rx.consultation_id AND p2.is_latest = TRUE
           LIMIT 1
         ) AS latest_prescription_id,
         (
           SELECT p2.version FROM prescriptions p2
           WHERE p2.consultation_id = rx.consultation_id AND p2.is_latest = TRUE
           LIMIT 1
         ) AS latest_rx_version,
         doc.full_name AS rx_doctor_name,
         rider.full_name AS rider_name
       FROM orders o
       INNER JOIN users pat ON pat.id = o.patient_user_id
       LEFT JOIN prescriptions rx ON rx.id = o.prescription_id
       LEFT JOIN users doc ON doc.id = rx.doctor_user_id
       LEFT JOIN users rider ON rider.id = o.rider_user_id
       ORDER BY
         CASE
           WHEN o.post_dispatch_hold = TRUE AND o.is_rx_on_hold = TRUE THEN -1
           WHEN o.status = 'ORDER_PLACED' THEN 0
           WHEN o.status = 'PHARMACIST_APPROVED' THEN 1
           WHEN o.status = 'OUT_FOR_DELIVERY' THEN 2
           WHEN o.status = 'DELIVERED' THEN 3
           ELSE 4
         END,
         o.created_at DESC
       LIMIT 100`
    );

    const orderIds = ordersRes.rows.map((o) => o.id as string);
    let itemsByOrder = new Map<string, Record<string, unknown>[]>();

    if (orderIds.length > 0) {
      const itemsRes = await pool.query(
        `SELECT
           oi.*,
           m.brand_name, m.salt_composition, m.strength, m.dosage_form, m.is_generic, m.schedule_class,
           sub.brand_name AS substitute_brand_name,
           sub.salt_composition AS substitute_salt,
           sub.strength AS substitute_strength,
           sub.dosage_form AS substitute_form,
           sub.price_inr AS substitute_price_inr
         FROM order_items oi
         INNER JOIN medicines m ON m.id = oi.medicine_id
         LEFT JOIN medicines sub ON sub.id = oi.substituted_medicine_id
         WHERE oi.order_id = ANY($1::uuid[])
         ORDER BY oi.id ASC`,
        [orderIds]
      );

      for (const row of itemsRes.rows) {
        const list = itemsByOrder.get(row.order_id as string) ?? [];
        list.push(row);
        itemsByOrder.set(row.order_id as string, list);
      }
    }

    const enriched = ordersRes.rows.map((o) => ({
      ...o,
      items: itemsByOrder.get(o.id as string) ?? []
    }));

    const alertsRes = await pool.query(
      `SELECT oa.id, oa.order_id, oa.alert_type, oa.title, oa.message, oa.is_acknowledged, oa.created_at,
              o.order_number
       FROM order_alerts oa
       INNER JOIN orders o ON o.id = oa.order_id
       WHERE oa.target_role = 'pharmacist'
       ORDER BY oa.is_acknowledged ASC, oa.created_at DESC
       LIMIT 40`
    );

    res.json({ orders: enriched, alerts: alertsRes.rows });
  } catch (err) {
    next(err);
  }
});

// Exact-match generic substitutes (same salt_composition, strength, dosage_form, active & non-controlled)
pharmacistRouter.get('/orders/:id/substitutes', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid order id' });
      return;
    }

    const orderItemsRes = await pool.query<{
      order_item_id: string;
      medicine_id: string;
      brand_name: string;
      salt_composition: string;
      strength: string;
      dosage_form: string;
      quantity: number;
    }>(
      `SELECT
         oi.id AS order_item_id, oi.medicine_id, oi.quantity,
         m.brand_name, m.salt_composition, m.strength, m.dosage_form
       FROM order_items oi
       INNER JOIN medicines m ON m.id = oi.medicine_id
       WHERE oi.order_id = $1`,
      [idCheck.data]
    );

    if (orderItemsRes.rowCount === 0) {
      res.status(404).json({ error: 'Order or items not found' });
      return;
    }

    const substitutesByItem: Record<string, Record<string, unknown>[]> = {};
    for (const item of orderItemsRes.rows) {
      const matches = await pool.query(
        `SELECT
           id, brand_name, salt_composition, strength, dosage_form, is_generic, price_inr, stock_qty
         FROM medicines
         WHERE id <> $1
           AND LOWER(salt_composition) = LOWER($2)
           AND LOWER(strength) = LOWER($3)
           AND LOWER(dosage_form) = LOWER($4)
           AND is_active = TRUE
           AND is_blocked_controlled = FALSE
           AND stock_qty >= $5
         ORDER BY is_generic DESC, price_inr ASC`,
        [
          item.medicine_id,
          item.salt_composition,
          item.strength,
          item.dosage_form,
          item.quantity
        ]
      );
      substitutesByItem[item.order_item_id] = matches.rows;
    }

    res.json({ substitutesByItem });
  } catch (err) {
    next(err);
  }
});

// Propose and confirm exact-match generic substitute (patient acceptance still required before approval)
pharmacistRouter.post('/orders/:id/substitute', async (req, res, next) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid order id' });
    return;
  }

  const parsed = substituteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Valid orderItemId, substituteMedicineId, and pharmacist confirmation required',
      details: parsed.error.flatten().fieldErrors
    });
    return;
  }

  const d = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const orderRes = await client.query<{
      id: string;
      status: string;
      is_rx_on_hold: boolean;
    }>('SELECT id, status, is_rx_on_hold FROM orders WHERE id = $1 FOR UPDATE', [idCheck.data]);
    const order = orderRes.rows[0];
    if (!order) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (order.status !== 'ORDER_PLACED') {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Generic substitutes can only be proposed while order is pending pharmacist review' });
      return;
    }
    if (order.is_rx_on_hold) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'Order is on hold because its prescription was superseded' });
      return;
    }

    const itemRes = await client.query<{
      id: string;
      order_id: string;
      medicine_id: string;
      quantity: number;
      salt_composition: string;
      strength: string;
      dosage_form: string;
    }>(
      `SELECT oi.id, oi.order_id, oi.medicine_id, oi.quantity,
              m.salt_composition, m.strength, m.dosage_form
       FROM order_items oi
       INNER JOIN medicines m ON m.id = oi.medicine_id
       WHERE oi.id = $1 AND oi.order_id = $2
       FOR UPDATE`,
      [d.orderItemId, idCheck.data]
    );
    const item = itemRes.rows[0];
    if (!item) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Order item not found' });
      return;
    }

    const subRes = await client.query<{
      id: string;
      brand_name: string;
      salt_composition: string;
      strength: string;
      dosage_form: string;
      is_active: boolean;
      is_blocked_controlled: boolean;
      stock_qty: number;
    }>(
      `SELECT id, brand_name, salt_composition, strength, dosage_form, is_active, is_blocked_controlled, stock_qty
       FROM medicines
       WHERE id = $1`,
      [d.substituteMedicineId]
    );
    const sub = subRes.rows[0];
    if (!sub || !sub.is_active || sub.is_blocked_controlled) {
      await client.query('ROLLBACK');
      res.status(422).json({ error: 'Substitute medicine is unavailable or controlled' });
      return;
    }

    const sameSalt = sub.salt_composition.trim().toLowerCase() === item.salt_composition.trim().toLowerCase();
    const sameStrength = sub.strength.trim().toLowerCase() === item.strength.trim().toLowerCase();
    const sameForm = sub.dosage_form.trim().toLowerCase() === item.dosage_form.trim().toLowerCase();

    if (!sameSalt || !sameStrength || !sameForm || sub.id === item.medicine_id) {
      await client.query('ROLLBACK');
      await recordSafetyEvent(req.user!.id, 'INVALID_SUBSTITUTE_BLOCKED', {
        orderId: idCheck.data,
        originalMedicineId: item.medicine_id,
        substituteMedicineId: sub.id,
        original: { salt: item.salt_composition, strength: item.strength, form: item.dosage_form },
        substitute: { salt: sub.salt_composition, strength: sub.strength, form: sub.dosage_form }
      });
      res.status(422).json({
        error: 'Generic substitute must match the exact active salt, strength, and dosage form.'
      });
      return;
    }

    if (sub.stock_qty < item.quantity) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: `Insufficient stock for ${sub.brand_name}` });
      return;
    }

    await client.query(
      `UPDATE order_items
       SET
         substituted_medicine_id = $1,
         substitution_confirmed_by = $2,
         substitution_confirmed_at = NOW(),
         substitution_reason = $3,
         substitution_status = 'PROPOSED_BY_PHARMACIST',
         patient_decided_at = NULL,
         patient_decision_by = NULL
       WHERE id = $4`,
      [sub.id, req.user!.id, d.reason ?? 'Pharmacist-confirmed generic substitute (exact salt, strength, form)', item.id]
    );

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'pharmacist',
      action: 'SUBSTITUTE_PROPOSED_BY_PHARMACIST',
      entityType: 'order_item',
      entityId: item.id,
      metadata: { orderId: idCheck.data, substituteMedicineId: sub.id }
    });

    res.json({
      ok: true,
      orderItemId: item.id,
      substitutionStatus: 'PROPOSED_BY_PHARMACIST',
      substituteBrandName: sub.brand_name
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Approve or Reject order (cannot approve superseded/held/missing-Rx orders or unaccepted substitutes; assigns rider on approval)
pharmacistRouter.post('/orders/:id/decision', async (req, res, next) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid order id' });
    return;
  }

  const parsed = decisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid pharmacist decision payload', details: parsed.error.flatten().fieldErrors });
    return;
  }

  const d = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const orderRes = await client.query<{
      id: string;
      status: string;
      prescription_id: string | null;
      uploaded_rx_id: string | null;
      is_rx_on_hold: boolean;
      rx_hold_reason: string | null;
    }>(
      `SELECT id, status, prescription_id, uploaded_rx_id, is_rx_on_hold, rx_hold_reason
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
    if (order.status !== 'ORDER_PLACED') {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: `Order cannot be decided from status ${order.status}`
      });
      return;
    }

    const itemsRes = await client.query<{
      id: string;
      medicine_id: string;
      quantity: number;
      requires_prescription: boolean;
      substituted_medicine_id: string | null;
      substitution_confirmed_by: string | null;
      substitution_status: string;
      is_blocked_controlled: boolean;
    }>(
      `SELECT oi.id, oi.medicine_id, oi.quantity, oi.requires_prescription,
              oi.substituted_medicine_id, oi.substitution_confirmed_by, oi.substitution_status,
              m.is_blocked_controlled
       FROM order_items oi
       INNER JOIN medicines m ON m.id = oi.medicine_id
       WHERE oi.order_id = $1`,
      [order.id]
    );

    if (d.decision === 'REJECT') {
      if (!d.note || d.note.trim().length < 3) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: 'Rejection reason is required' });
        return;
      }

      // Restore stock for active item (either accepted substitute or original)
      for (const item of itemsRes.rows) {
        const stockMedId =
          item.substitution_status === 'ACCEPTED_BY_PATIENT' && item.substituted_medicine_id
            ? item.substituted_medicine_id
            : item.medicine_id;
        await client.query('UPDATE medicines SET stock_qty = stock_qty + $1 WHERE id = $2', [
          item.quantity,
          stockMedId
        ]);
      }

      const updated = await client.query(
        `UPDATE orders
         SET
           status = 'PHARMACIST_REJECTED',
           pharmacist_user_id = $1,
           pharmacist_note = $2,
           pharmacist_decided_at = NOW()
         WHERE id = $3
         RETURNING id, status, pharmacist_note, pharmacist_decided_at`,
        [req.user!.id, d.note.trim(), order.id]
      );

      await client.query('COMMIT');

      await recordAudit({
        actorUserId: req.user!.id,
        actorRole: 'pharmacist',
        action: 'ORDER_REJECTED_BY_PHARMACIST',
        entityType: 'order',
        entityId: order.id,
        metadata: { note: d.note.trim() }
      });

      res.json({ order: updated.rows[0] });
      return;
    }

    // APPROVE checks:
    // 1. Block if order is on hold from superseded prescription
    if (order.is_rx_on_hold) {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: order.rx_hold_reason || 'Order is on hold because its prescription was superseded'
      });
      return;
    }

    // 2. Block if any item requires prescription and prescription/upload is missing
    const needsRx = itemsRes.rows.some((i) => i.requires_prescription);
    if (needsRx && !order.prescription_id && !order.uploaded_rx_id) {
      await client.query('ROLLBACK');
      res.status(422).json({
        error: 'Cannot approve order with prescription medicines and no prescription'
      });
      return;
    }

    // 3. If linked to an in-app prescription, ensure it is NOT superseded and doctor is still VERIFIED
    if (order.prescription_id) {
      const rxRes = await client.query<{ is_latest: boolean; verification_status: string }>(
        `SELECT p.is_latest, dp.verification_status
         FROM prescriptions p
         INNER JOIN doctor_profiles dp ON dp.user_id = p.doctor_user_id
         WHERE p.id = $1`,
        [order.prescription_id]
      );
      const rx = rxRes.rows[0];
      if (!rx || !rx.is_latest) {
        await client.query('ROLLBACK');
        res.status(409).json({
          error: 'Cannot approve order: linked prescription was superseded by a newer version'
        });
        return;
      }
      if (rx.verification_status !== 'VERIFIED') {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Cannot approve order: prescribing doctor is not verified' });
        return;
      }
    }

    // 4. Block controlled drugs
    if (itemsRes.rows.some((i) => i.is_blocked_controlled)) {
      await client.query('ROLLBACK');
      res.status(422).json({ error: 'Controlled drugs cannot be approved' });
      return;
    }

    // 5. Block if any substitute was proposed/declined without patient acceptance (or missing pharmacist confirmation)
    for (const item of itemsRes.rows) {
      if (item.substitution_status === 'PROPOSED_BY_PHARMACIST') {
        await client.query('ROLLBACK');
        res.status(409).json({
          error: 'Patient must accept the proposed generic substitute before order approval'
        });
        return;
      }
      if (item.substitution_status === 'DECLINED_BY_PATIENT') {
        await client.query('ROLLBACK');
        res.status(409).json({
          error: 'Patient declined the proposed generic substitute; reject or propose an alternative first'
        });
        return;
      }
      if (
        item.substitution_status === 'ACCEPTED_BY_PATIENT' &&
        (!item.substituted_medicine_id || !item.substitution_confirmed_by)
      ) {
        await client.query('ROLLBACK');
        res.status(422).json({ error: 'Generic substitute requires pharmacist confirmation' });
        return;
      }
    }

    // 6. Assign an active rider
    if (!d.riderUserId) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'Assigning a rider (riderUserId) is required on approval' });
      return;
    }
    const riderRes = await client.query<{ id: string }>(
      "SELECT id FROM users WHERE id = $1 AND role = 'rider' AND is_active = TRUE",
      [d.riderUserId]
    );
    if (riderRes.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'Selected rider not found or inactive' });
      return;
    }

    const updated = await client.query(
      `UPDATE orders
       SET
         status = 'PHARMACIST_APPROVED',
         pharmacist_user_id = $1,
         pharmacist_note = $2,
         pharmacist_decided_at = NOW(),
         pharmacist_approved_at = NOW(),
         rider_user_id = $3
       WHERE id = $4
       RETURNING id, status, rider_user_id, pharmacist_approved_at`,
      [req.user!.id, d.note?.trim() || null, d.riderUserId, order.id]
    );

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'pharmacist',
      action: 'ORDER_APPROVED_BY_PHARMACIST',
      entityType: 'order',
      entityId: order.id,
      metadata: { riderUserId: d.riderUserId }
    });

    res.json({ order: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Pharmacist reviews an already-dispatched order paused by a post-dispatch prescription correction
pharmacistRouter.post('/orders/:id/review-hold', async (req, res, next) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid order id' });
    return;
  }

  const parsed = reviewHoldSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Decision and review note (3+ chars) are required' });
    return;
  }

  const d = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const orderRes = await client.query<{
      id: string;
      order_number: string;
      patient_user_id: string;
      status: string;
      is_rx_on_hold: boolean;
      post_dispatch_hold: boolean;
    }>(
      `SELECT id, order_number, patient_user_id, status, is_rx_on_hold, post_dispatch_hold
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
    if (order.status !== 'OUT_FOR_DELIVERY' || !order.is_rx_on_hold) {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: 'Post-dispatch hold review applies only to OUT_FOR_DELIVERY orders currently on hold'
      });
      return;
    }

    if (d.decision === 'CLEAR_FOR_DELIVERY') {
      const updated = await client.query(
        `UPDATE orders
         SET
           is_rx_on_hold = FALSE,
           rx_hold_reviewed_at = NOW(),
           rx_hold_reviewed_by = $1,
           rx_hold_review_note = $2
         WHERE id = $3
         RETURNING id, status, is_rx_on_hold, rx_hold_reviewed_at, rx_hold_review_note`,
        [req.user!.id, d.note, order.id]
      );

      await client.query(
        `UPDATE order_alerts
         SET is_acknowledged = TRUE, acknowledged_by = $1, acknowledged_at = NOW()
         WHERE order_id = $2 AND target_role = 'pharmacist' AND is_acknowledged = FALSE`,
        [req.user!.id, order.id]
      );

      await client.query(
        `INSERT INTO order_alerts (order_id, target_role, target_user_id, alert_type, title, message)
         VALUES ($1, 'patient', $2, 'POST_DISPATCH_CLEARED', $3, $4)`,
        [
          order.id,
          order.patient_user_id,
          `Delivery cleared for Order #${order.order_number}`,
          `Pharmacist reviewed the updated prescription and cleared Order #${order.order_number} for delivery handover: ${d.note}`
        ]
      );

      await client.query('COMMIT');

      await recordAudit({
        actorUserId: req.user!.id,
        actorRole: 'pharmacist',
        action: 'PHARMACIST_CLEARED_POST_DISPATCH_HOLD',
        entityType: 'order',
        entityId: order.id,
        metadata: { note: d.note }
      });

      res.json({ order: updated.rows[0] });
      return;
    }

    // RECALL_REJECT: recall packet and mark PHARMACIST_REJECTED; restore inventory
    const itemsRes = await client.query<{
      medicine_id: string;
      quantity: number;
      substituted_medicine_id: string | null;
      substitution_status: string;
    }>(
      `SELECT medicine_id, quantity, substituted_medicine_id, substitution_status
       FROM order_items
       WHERE order_id = $1`,
      [order.id]
    );
    for (const item of itemsRes.rows) {
      const stockMedId =
        item.substitution_status === 'ACCEPTED_BY_PATIENT' && item.substituted_medicine_id
          ? item.substituted_medicine_id
          : item.medicine_id;
      await client.query('UPDATE medicines SET stock_qty = stock_qty + $1 WHERE id = $2', [
        item.quantity,
        stockMedId
      ]);
    }

    const updated = await client.query(
      `UPDATE orders
       SET
         status = 'PHARMACIST_REJECTED',
         pharmacist_user_id = $1,
         pharmacist_note = $2,
         pharmacist_decided_at = NOW(),
         rx_hold_reviewed_at = NOW(),
         rx_hold_reviewed_by = $1,
         rx_hold_review_note = $2
       WHERE id = $3
       RETURNING id, status, is_rx_on_hold, pharmacist_note, rx_hold_reviewed_at, rx_hold_review_note`,
      [req.user!.id, d.note, order.id]
    );

    await client.query(
      `UPDATE order_alerts
       SET is_acknowledged = TRUE, acknowledged_by = $1, acknowledged_at = NOW()
       WHERE order_id = $2 AND target_role = 'pharmacist' AND is_acknowledged = FALSE`,
      [req.user!.id, order.id]
    );

    await client.query(
      `INSERT INTO order_alerts (order_id, target_role, target_user_id, alert_type, title, message)
       VALUES ($1, 'patient', $2, 'POST_DISPATCH_RECALLED', $3, $4)`,
      [
        order.id,
        order.patient_user_id,
        `Order #${order.order_number} recalled after prescription correction`,
        `Pharmacist reviewed your corrected prescription and recalled Order #${order.order_number}: ${d.note}. Please reorder using your updated prescription.`
      ]
    );

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'pharmacist',
      action: 'PHARMACIST_RECALLED_DISPATCHED_ORDER',
      entityType: 'order',
      entityId: order.id,
      metadata: { note: d.note }
    });

    res.json({ order: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Issue a fresh delivery OTP after 5-attempt lockout with a logged reason
pharmacistRouter.post('/orders/:id/reissue-otp', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid order id' });
      return;
    }

    const parsed = reissueOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'A clear reason (3-300 characters) is required' });
      return;
    }

    const result = await reissueLockedOrderOtp({
      orderId: idCheck.data,
      actorUserId: req.user!.id,
      actorRole: 'pharmacist',
      reason: parsed.data.reason
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ order: result.order });
  } catch (err) {
    next(err);
  }
});
