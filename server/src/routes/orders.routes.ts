import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireRole } from '../middleware/rbac.js';
import { recordAudit, recordSafetyEvent } from '../services/audit.js';
import { decryptOtp, encryptOtp, hmacOtp } from '../services/crypto.js';
import { isControlledScheduleClass } from '../services/safety.js';
import { PRIVATE_UPLOADS_DIR } from './uploads.routes.js';

export const ordersRouter = Router();

const uuidSchema = z.string().uuid();

const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        medicineId: z.string().uuid(),
        quantity: z.coerce.number().int().min(1).max(50)
      })
    )
    .min(1)
    .max(25),
  familyMemberId: z.string().uuid().optional().nullable(),
  prescriptionId: z.string().uuid().optional().nullable(),
  uploadedRxId: z.string().uuid().optional().nullable(),
  consentId: z.string().uuid(),
  paymentMethod: z.enum(['COD', 'TEST_ONLINE']),
  deliveryAddress: z.string().trim().min(5).max(300),
  deliveryPhone: z.string().trim().regex(/^\+?[0-9]{10,15}$/, 'Valid delivery phone required')
});

ordersRouter.post('/', requireRole('patient'), async (req, res, next) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid order payload', details: parsed.error.flatten().fieldErrors });
    return;
  }

  const d = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Verify consent record
    const consentRes = await client.query<{
      id: string;
      user_id: string;
      consent_type: string;
      accepted: boolean;
    }>('SELECT id, user_id, consent_type, accepted FROM consent_records WHERE id = $1', [
      d.consentId
    ]);
    const consent = consentRes.rows[0];
    if (
      !consent ||
      consent.user_id !== req.user!.id ||
      consent.consent_type !== 'PRESCRIPTION_ORDER' ||
      !consent.accepted
    ) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'Accepted order consent is required' });
      return;
    }

    // 2. Verify optional family member ownership
    if (d.familyMemberId) {
      const famRes = await client.query<{ account_user_id: string }>(
        'SELECT account_user_id FROM family_members WHERE id = $1',
        [d.familyMemberId]
      );
      if (famRes.rowCount === 0 || famRes.rows[0].account_user_id !== req.user!.id) {
        await client.query('ROLLBACK');
        res.status(403).json({ error: 'Forbidden: invalid family member selection' });
        return;
      }
    }

    // 3. Verify optional in-app prescription ownership
    if (d.prescriptionId) {
      const rxRes = await client.query<{ patient_user_id: string; is_latest: boolean }>(
        'SELECT patient_user_id, is_latest FROM prescriptions WHERE id = $1',
        [d.prescriptionId]
      );
      if (rxRes.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Linked prescription not found' });
        return;
      }
      if (rxRes.rows[0].patient_user_id !== req.user!.id) {
        await client.query('ROLLBACK');
        res.status(403).json({ error: 'Forbidden: cannot order using another patient prescription' });
        return;
      }
    }

    // 4. Verify optional uploaded prescription ownership
    let uploadedRxFilename: string | null = null;
    if (d.uploadedRxId) {
      const upRes = await client.query<{ patient_user_id: string; storage_filename: string }>(
        'SELECT patient_user_id, storage_filename FROM uploaded_prescriptions WHERE id = $1',
        [d.uploadedRxId]
      );
      if (upRes.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Uploaded prescription not found' });
        return;
      }
      if (upRes.rows[0].patient_user_id !== req.user!.id) {
        await client.query('ROLLBACK');
        res.status(403).json({ error: 'Forbidden: cannot use another patient uploaded prescription' });
        return;
      }
      uploadedRxFilename = upRes.rows[0].storage_filename;
    }

    // 5. Load authoritative medicine rows & calculate totals strictly on the server
    const medIds = [...new Set(d.items.map((i) => i.medicineId))];
    const medsRes = await client.query<{
      id: string;
      brand_name: string;
      requires_prescription: boolean;
      schedule_class: string;
      is_blocked_controlled: boolean;
      price_inr: string;
      stock_qty: number;
      is_active: boolean;
    }>(
      `SELECT id, brand_name, requires_prescription, schedule_class, is_blocked_controlled, price_inr, stock_qty, is_active
       FROM medicines
       WHERE id = ANY($1::uuid[])
       FOR UPDATE`,
      [medIds]
    );
    const medMap = new Map(medsRes.rows.map((m) => [m.id, m]));

    // Consolidate duplicate medicineIds if sent
    const qtyByMed = new Map<string, number>();
    for (const item of d.items) {
      qtyByMed.set(item.medicineId, (qtyByMed.get(item.medicineId) ?? 0) + item.quantity);
    }

    let anyRequiresRx = false;
    let serverTotalPaise = 0;
    const preparedItems: {
      medicineId: string;
      quantity: number;
      unitPriceInr: number;
      requiresPrescription: boolean;
    }[] = [];

    for (const [medicineId, quantity] of qtyByMed.entries()) {
      const med = medMap.get(medicineId);
      if (!med || !med.is_active) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: 'One or more medicines are unavailable' });
        return;
      }
      if (med.is_blocked_controlled || isControlledScheduleClass(med.schedule_class)) {
        await client.query('ROLLBACK');
        await recordSafetyEvent(req.user!.id, 'SCHEDULE_X_BLOCKED', {
          medicineId: med.id,
          brandName: med.brand_name,
          scheduleClass: med.schedule_class,
          context: 'ORDER'
        });
        res.status(422).json({
          error: `Schedule X, narcotic, and psychotropic medicines (${med.brand_name}) cannot be ordered.`
        });
        return;
      }
      if (med.stock_qty < quantity) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: `Insufficient stock for ${med.brand_name}` });
        return;
      }

      const unitPriceInr = Number(med.price_inr);
      serverTotalPaise += Math.round(unitPriceInr * 100) * quantity;
      if (med.requires_prescription) {
        anyRequiresRx = true;
      }

      preparedItems.push({
        medicineId: med.id,
        quantity,
        unitPriceInr,
        requiresPrescription: med.requires_prescription
      });
    }

    if (anyRequiresRx && !d.prescriptionId && !d.uploadedRxId) {
      await client.query('ROLLBACK');
      res.status(400).json({
        error: 'Prescription medicines require an in-app doctor prescription or an uploaded prescription.'
      });
      return;
    }

    const requiresPharmacistApproval = anyRequiresRx || Boolean(d.uploadedRxId);
    const serverTotalInr = (serverTotalPaise / 100).toFixed(2);
    const orderNumber = `RC-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`;
    const otpPlain = String(crypto.randomInt(1000, 10000));
    const otpHmacValue = hmacOtp(otpPlain);
    const otpEncryptedValue = encryptOtp(otpPlain);

    const orderInsert = await client.query<{ id: string }>(
      `INSERT INTO orders (
         order_number, patient_user_id, family_member_id, prescription_id,
         uploaded_rx_path, uploaded_rx_id, consent_id, requires_pharmacist_approval,
         status, payment_method, payment_status, total_inr, delivery_address,
         delivery_phone, otp_hmac, otp_encrypted
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ORDER_PLACED', $9, 'PENDING', $10, $11, $12, $13, $14)
       RETURNING id`,
      [
        orderNumber,
        req.user!.id,
        d.familyMemberId ?? null,
        d.prescriptionId ?? null,
        uploadedRxFilename,
        d.uploadedRxId ?? null,
        d.consentId,
        requiresPharmacistApproval,
        d.paymentMethod,
        serverTotalInr,
        d.deliveryAddress,
        d.deliveryPhone,
        otpHmacValue,
        otpEncryptedValue
      ]
    );
    const orderId = orderInsert.rows[0].id;

    for (const item of preparedItems) {
      await client.query(
        `INSERT INTO order_items (order_id, medicine_id, quantity, unit_price_inr, requires_prescription)
         VALUES ($1, $2, $3, $4, $5)`,
        [orderId, item.medicineId, item.quantity, item.unitPriceInr.toFixed(2), item.requiresPrescription]
      );
      await client.query('UPDATE medicines SET stock_qty = stock_qty - $1 WHERE id = $2', [
        item.quantity,
        item.medicineId
      ]);
    }

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'patient',
      action: 'ORDER_PLACED',
      entityType: 'order',
      entityId: orderId,
      metadata: {
        orderNumber,
        totalInr: serverTotalInr,
        requiresPharmacistApproval,
        paymentMethod: d.paymentMethod
      }
    });

    res.status(201).json({
      order: {
        id: orderId,
        order_number: orderNumber,
        status: 'ORDER_PLACED',
        requires_pharmacist_approval: requiresPharmacistApproval,
        payment_method: d.paymentMethod,
        payment_status: 'PENDING',
        total_inr: serverTotalInr,
        delivery_code: otpPlain
      }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

ordersRouter.get('/', requireRole('patient'), async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         id, order_number, status, requires_pharmacist_approval,
         payment_method, payment_status, total_inr, delivery_address,
         delivery_phone, prescription_id, uploaded_rx_id, created_at
       FROM orders
       WHERE patient_user_id = $1
       ORDER BY created_at DESC`,
      [req.user!.id]
    );
    res.json({ orders: result.rows });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get('/:id', requireRole('patient'), async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid order id' });
      return;
    }

    const orderRes = await pool.query('SELECT * FROM orders WHERE id = $1', [idCheck.data]);
    const order = orderRes.rows[0];
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (order.patient_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot view another patient order' });
      return;
    }

    const itemsRes = await pool.query(
      `SELECT
         oi.*,
         m.brand_name,
         m.salt_composition,
         m.strength,
         m.dosage_form
       FROM order_items oi
       INNER JOIN medicines m ON m.id = oi.medicine_id
       WHERE oi.order_id = $1`,
      [idCheck.data]
    );

    const deliveryCode = decryptOtp(order.otp_encrypted as string);
    const { otp_hmac: _h, otp_encrypted: _e, ...safeOrder } = order;

    res.json({
      order: {
        ...safeOrder,
        delivery_code: deliveryCode
      },
      items: itemsRes.rows
    });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post('/:id/pay-test', requireRole('patient'), async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid order id' });
      return;
    }

    const orderRes = await pool.query<{
      id: string;
      patient_user_id: string;
      payment_method: string;
      payment_status: string;
    }>('SELECT id, patient_user_id, payment_method, payment_status FROM orders WHERE id = $1', [
      idCheck.data
    ]);
    const order = orderRes.rows[0];
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (order.patient_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot pay for another patient order' });
      return;
    }
    if (order.payment_method !== 'TEST_ONLINE') {
      res.status(400).json({ error: 'Test payment is only valid for TEST_ONLINE orders' });
      return;
    }

    const updated = await pool.query(
      `UPDATE orders SET payment_status = 'SIMULATED_PAID' WHERE id = $1 RETURNING id, payment_status`,
      [idCheck.data]
    );

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'patient',
      action: 'TEST_PAYMENT_SIMULATED',
      entityType: 'order',
      entityId: idCheck.data
    });

    res.json({ order: updated.rows[0], simulated: true });
  } catch (err) {
    next(err);
  }
});

// Private uploaded prescription download (owning patient, pharmacist, or admin ONLY)
ordersRouter.get(
  '/:id/uploaded-prescription',
  requireRole('patient', 'pharmacist', 'admin'),
  async (req, res, next) => {
    try {
      const idCheck = uuidSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        res.status(400).json({ error: 'Invalid order id' });
        return;
      }

      const orderRes = await pool.query<{
        id: string;
        patient_user_id: string;
        uploaded_rx_id: string | null;
      }>('SELECT id, patient_user_id, uploaded_rx_id FROM orders WHERE id = $1', [idCheck.data]);

      const order = orderRes.rows[0];
      if (!order || !order.uploaded_rx_id) {
        res.status(404).json({ error: 'Uploaded prescription not found for this order' });
        return;
      }
      if (req.user!.role === 'patient' && order.patient_user_id !== req.user!.id) {
        res.status(403).json({ error: 'Forbidden: cannot access another patient uploaded prescription' });
        return;
      }

      const fileRes = await pool.query<{
        storage_filename: string;
        original_filename: string;
        mime_type: string;
      }>('SELECT storage_filename, original_filename, mime_type FROM uploaded_prescriptions WHERE id = $1', [
        order.uploaded_rx_id
      ]);
      const fileRow = fileRes.rows[0];
      if (!fileRow) {
        res.status(404).json({ error: 'Uploaded file record missing' });
        return;
      }

      const fullPath = path.join(PRIVATE_UPLOADS_DIR, path.basename(fileRow.storage_filename));
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Uploaded file not found on storage' });
        return;
      }

      res.setHeader('Content-Type', fileRow.mime_type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${fileRow.original_filename.replace(/"/g, '')}"`
      );
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      next(err);
    }
  }
);
