import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireAuth, requireRole } from '../middleware/rbac.js';
import { recordAudit, recordSafetyEvent } from '../services/audit.js';
import { buildPrescriptionPdfBuffer } from '../services/pdf.js';
import { isControlledScheduleClass } from '../services/safety.js';

export const prescriptionsRouter = Router();

const uuidSchema = z.string().uuid();

const rxItemInputSchema = z.object({
  medicineId: z.string().uuid(),
  schedulePattern: z.string().trim().min(2).max(120),
  foodInstruction: z.string().trim().min(2).max(80),
  durationDays: z.coerce.number().int().min(1).max(180),
  quantity: z.coerce.number().int().min(1).max(500),
  notes: z.string().trim().max(250).optional().nullable()
});

const createRxSchema = z.object({
  consultationId: z.string().uuid(),
  generalAdvice: z.string().trim().max(600).optional().nullable(),
  items: z.array(rxItemInputSchema).min(1).max(12)
});

const createCorrectionSchema = z.object({
  correctionReason: z.string().trim().min(3).max(400),
  generalAdvice: z.string().trim().max(600).optional().nullable(),
  items: z.array(rxItemInputSchema).min(1).max(12)
});

async function loadAndValidateMedicines(
  client: import('pg').PoolClient,
  actorUserId: string,
  items: z.infer<typeof rxItemInputSchema>[]
) {
  const medIds = [...new Set(items.map((i) => i.medicineId))];
  const medsRes = await client.query<{
    id: string;
    brand_name: string;
    salt_composition: string;
    strength: string;
    dosage_form: string;
    schedule_class: string;
    is_blocked_controlled: boolean;
    is_active: boolean;
  }>(
    `SELECT id, brand_name, salt_composition, strength, dosage_form, schedule_class, is_blocked_controlled, is_active
     FROM medicines
     WHERE id = ANY($1::uuid[])`,
    [medIds]
  );

  const medMap = new Map(medsRes.rows.map((m) => [m.id, m]));
  for (const item of items) {
    const med = medMap.get(item.medicineId);
    if (!med || !med.is_active) {
      return { ok: false, errorStatus: 400, errorMessage: 'Invalid or inactive medicine selected' } as const;
    }
    if (med.is_blocked_controlled || isControlledScheduleClass(med.schedule_class)) {
      await recordSafetyEvent(actorUserId, 'SCHEDULE_X_BLOCKED', {
        medicineId: med.id,
        brandName: med.brand_name,
        scheduleClass: med.schedule_class,
        context: 'PRESCRIPTION'
      });
      return {
        ok: false,
        errorStatus: 422,
        errorMessage: `Schedule X, narcotic, and psychotropic medicines (${med.brand_name}) are strictly blocked.`
      } as const;
    }
  }
  return { ok: true, medMap } as const;
}

async function authorizePrescriptionRead(
  prescriptionId: string,
  user: Express.Request['user']
): Promise<{ status: number; error?: string; row?: Record<string, unknown> }> {
  if (!user) return { status: 401, error: 'Authentication required' };

  const rxRes = await pool.query(
    `SELECT
       p.*,
       doc.full_name AS doctor_name,
       dp.specialty AS doctor_specialty,
       dp.registration_council AS doctor_council,
       fm.full_name AS patient_name,
       fm.age_years AS patient_age,
       fm.sex AS patient_sex
     FROM prescriptions p
     INNER JOIN users doc ON doc.id = p.doctor_user_id
     INNER JOIN doctor_profiles dp ON dp.user_id = doc.id
     INNER JOIN family_members fm ON fm.id = p.family_member_id
     WHERE p.id = $1`,
    [prescriptionId]
  );

  const rx = rxRes.rows[0];
  if (!rx) return { status: 404, error: 'Prescription not found' };

  if (user.role === 'patient') {
    if (rx.patient_user_id !== user.id) {
      return { status: 403, error: 'Forbidden: cannot open another patient prescription' };
    }
    return { status: 200, row: rx };
  }

  if (user.role === 'doctor') {
    if (rx.doctor_user_id !== user.id) {
      return { status: 403, error: 'Forbidden: cannot open another doctor prescription' };
    }
    return { status: 200, row: rx };
  }

  if (user.role === 'pharmacist') {
    const orderLink = await pool.query(
      'SELECT 1 FROM orders WHERE prescription_id = $1 LIMIT 1',
      [prescriptionId]
    );
    if (orderLink.rowCount === 0) {
      return {
        status: 403,
        error: 'Forbidden: pharmacist can open prescriptions only when linked to a medicine order'
      };
    }
    return { status: 200, row: rx };
  }

  if (user.role === 'admin') {
    return { status: 200, row: rx };
  }

  return { status: 403, error: 'Forbidden: riders and unauthorized roles cannot open prescriptions' };
}

// Create initial v1 prescription (only VERIFIED doctor assigned to the consultation)
prescriptionsRouter.post('/', requireRole('doctor'), async (req, res, next) => {
  const parsed = createRxSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid prescription payload', details: parsed.error.flatten().fieldErrors });
    return;
  }

  const d = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Check live verified doctor profile
    const docRes = await client.query<{
      verification_status: string;
      registration_number: string;
    }>('SELECT verification_status, registration_number FROM doctor_profiles WHERE user_id = $1', [
      req.user!.id
    ]);
    const docProfile = docRes.rows[0];
    if (
      !docProfile ||
      docProfile.verification_status !== 'VERIFIED' ||
      !docProfile.registration_number.trim()
    ) {
      await client.query('ROLLBACK');
      await recordSafetyEvent(req.user!.id, 'UNVERIFIED_DOCTOR_BLOCKED', {
        consultationId: d.consultationId,
        context: 'PRESCRIPTION'
      });
      res.status(403).json({ error: 'Only Admin-verified doctors with a valid registration number can prescribe' });
      return;
    }

    // 2. Check consultation assignment
    const cRes = await client.query<{
      id: string;
      patient_user_id: string;
      family_member_id: string;
      doctor_user_id: string;
      status: string;
    }>(
      'SELECT id, patient_user_id, family_member_id, doctor_user_id, status FROM consultations WHERE id = $1 FOR UPDATE',
      [d.consultationId]
    );
    const consultation = cRes.rows[0];
    if (!consultation) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Consultation not found' });
      return;
    }
    if (consultation.doctor_user_id !== req.user!.id) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden: only the doctor assigned to this consultation can prescribe for it' });
      return;
    }
    if (consultation.status === 'CANCELLED') {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'Cannot prescribe for a cancelled consultation' });
      return;
    }

    // 3. Reject if prescription already exists (must use /correction)
    const existingRx = await client.query('SELECT id FROM prescriptions WHERE consultation_id = $1 LIMIT 1', [
      consultation.id
    ]);
    if (existingRx.rowCount && existingRx.rowCount > 0) {
      await client.query('ROLLBACK');
      res.status(409).json({
        error: 'A prescription is already issued for this consultation. Create a correction version instead.'
      });
      return;
    }

    // 4. Block Schedule X / narcotic / psychotropic drugs
    const medCheck = await loadAndValidateMedicines(client, req.user!.id, d.items);
    if (!medCheck.ok) {
      await client.query('ROLLBACK');
      res.status(medCheck.errorStatus).json({ error: medCheck.errorMessage });
      return;
    }

    const rxInsert = await client.query<{ id: string }>(
      `INSERT INTO prescriptions (
         consultation_id, patient_user_id, family_member_id, doctor_user_id,
         doctor_reg_snapshot, general_advice, version, is_latest
       )
       VALUES ($1, $2, $3, $4, $5, $6, 1, TRUE)
       RETURNING id`,
      [
        consultation.id,
        consultation.patient_user_id,
        consultation.family_member_id,
        req.user!.id,
        docProfile.registration_number,
        d.generalAdvice?.trim() || null
      ]
    );
    const rxId = rxInsert.rows[0].id;

    for (const item of d.items) {
      const med = medCheck.medMap.get(item.medicineId)!;
      await client.query(
        `INSERT INTO prescription_items (
           prescription_id, medicine_id, medicine_name_snapshot, salt_snapshot,
           strength_snapshot, dosage_form_snapshot, schedule_pattern, food_instruction,
           duration_days, quantity, notes
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          rxId,
          med.id,
          med.brand_name,
          med.salt_composition,
          med.strength,
          med.dosage_form,
          item.schedulePattern,
          item.foodInstruction,
          item.durationDays,
          item.quantity,
          item.notes?.trim() || null
        ]
      );
    }

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'doctor',
      action: 'PRESCRIPTION_ISSUED',
      entityType: 'prescription',
      entityId: rxId,
      metadata: { consultationId: consultation.id, version: 1 }
    });

    res.status(201).json({ prescriptionId: rxId, version: 1 });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Issue an immutable correction version (v2, v3...) superseding the previous prescription
prescriptionsRouter.post('/:id/correction', requireRole('doctor'), async (req, res, next) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid prescription id' });
    return;
  }

  const parsed = createCorrectionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Correction reason and valid items are required', details: parsed.error.flatten().fieldErrors });
    return;
  }

  const d = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const docRes = await client.query<{
      verification_status: string;
      registration_number: string;
    }>('SELECT verification_status, registration_number FROM doctor_profiles WHERE user_id = $1', [
      req.user!.id
    ]);
    const docProfile = docRes.rows[0];
    if (
      !docProfile ||
      docProfile.verification_status !== 'VERIFIED' ||
      !docProfile.registration_number.trim()
    ) {
      await client.query('ROLLBACK');
      await recordSafetyEvent(req.user!.id, 'UNVERIFIED_DOCTOR_BLOCKED', {
        prescriptionId: idCheck.data,
        context: 'PRESCRIPTION_CORRECTION'
      });
      res.status(403).json({ error: 'Only Admin-verified doctors can issue prescription corrections' });
      return;
    }

    const targetRes = await client.query<{
      id: string;
      consultation_id: string;
      patient_user_id: string;
      family_member_id: string;
      doctor_user_id: string;
    }>(
      'SELECT id, consultation_id, patient_user_id, family_member_id, doctor_user_id FROM prescriptions WHERE id = $1',
      [idCheck.data]
    );
    const target = targetRes.rows[0];
    if (!target) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Prescription not found' });
      return;
    }
    if (target.doctor_user_id !== req.user!.id) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden: only the assigned doctor can correct this prescription' });
      return;
    }

    const medCheck = await loadAndValidateMedicines(client, req.user!.id, d.items);
    if (!medCheck.ok) {
      await client.query('ROLLBACK');
      res.status(medCheck.errorStatus).json({ error: medCheck.errorMessage });
      return;
    }

    const versionsRes = await client.query<{ id: string; version: number; is_latest: boolean }>(
      `SELECT id, version, is_latest
       FROM prescriptions
       WHERE consultation_id = $1
       ORDER BY version DESC
       FOR UPDATE`,
      [target.consultation_id]
    );
    const latest = versionsRes.rows[0];
    const nextVersion = (latest?.version ?? 0) + 1;

    if (latest && latest.is_latest) {
      await client.query('UPDATE prescriptions SET is_latest = FALSE WHERE id = $1', [latest.id]);
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO prescriptions (
         consultation_id, patient_user_id, family_member_id, doctor_user_id,
         doctor_reg_snapshot, general_advice, version, supersedes_prescription_id,
         correction_reason, is_latest
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
       RETURNING id`,
      [
        target.consultation_id,
        target.patient_user_id,
        target.family_member_id,
        req.user!.id,
        docProfile.registration_number,
        d.generalAdvice?.trim() || null,
        nextVersion,
        latest?.id ?? target.id,
        d.correctionReason
      ]
    );
    const newRxId = inserted.rows[0].id;

    for (const item of d.items) {
      const med = medCheck.medMap.get(item.medicineId)!;
      await client.query(
        `INSERT INTO prescription_items (
           prescription_id, medicine_id, medicine_name_snapshot, salt_snapshot,
           strength_snapshot, dosage_form_snapshot, schedule_pattern, food_instruction,
           duration_days, quantity, notes
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          newRxId,
          med.id,
          med.brand_name,
          med.salt_composition,
          med.strength,
          med.dosage_form,
          item.schedulePattern,
          item.foodInstruction,
          item.durationDays,
          item.quantity,
          item.notes?.trim() || null
        ]
      );
    }

    // Hold ALL un-delivered active orders (unshipped AND already out for delivery) linked to older Rx versions
    const holdReason = `Prescription superseded by Version ${nextVersion}: ${d.correctionReason}`;
    const heldOrdersRes = await client.query<{
      id: string;
      order_number: string;
      status: string;
      patient_user_id: string;
    }>(
      `UPDATE orders
       SET
         is_rx_on_hold = TRUE,
         rx_hold_reason = $1,
         post_dispatch_hold = CASE WHEN status = 'OUT_FOR_DELIVERY' THEN TRUE ELSE post_dispatch_hold END,
         rx_hold_reviewed_at = NULL,
         rx_hold_reviewed_by = NULL,
         rx_hold_review_note = NULL,
         status = CASE WHEN status = 'PHARMACIST_APPROVED' THEN 'ORDER_PLACED' ELSE status END
       WHERE prescription_id IN (
         SELECT id FROM prescriptions WHERE consultation_id = $2 AND id <> $3
       )
         AND status IN ('ORDER_PLACED', 'PHARMACIST_APPROVED', 'OUT_FOR_DELIVERY')
       RETURNING id, order_number, status, patient_user_id`,
      [holdReason, target.consultation_id, newRxId]
    );

    for (const held of heldOrdersRes.rows) {
      if (held.status === 'OUT_FOR_DELIVERY') {
        await client.query(
          `INSERT INTO order_alerts (order_id, target_role, target_user_id, alert_type, title, message)
           VALUES
             ($1, 'pharmacist', NULL, 'POST_DISPATCH_RX_CORRECTED', $2, $3),
             ($1, 'patient', $4, 'POST_DISPATCH_RX_CORRECTED', $5, $6)`,
          [
            held.id,
            `URGENT: Dispatched Order #${held.order_number} prescription updated`,
            `Doctor issued prescription Version ${nextVersion} (${d.correctionReason}) while Order #${held.order_number} is out for delivery. Handover confirmation is stopped until you review this order.`,
            held.patient_user_id,
            `Prescription updated while Order #${held.order_number} is out for delivery`,
            `Your doctor issued prescription Version ${nextVersion} after dispatch. Delivery OTP confirmation is paused until a pharmacist reviews your updated prescription.`
          ]
        );
      }
    }

    await client.query('COMMIT');

    for (const held of heldOrdersRes.rows) {
      await recordAudit({
        actorUserId: req.user!.id,
        actorRole: 'doctor',
        action:
          held.status === 'OUT_FOR_DELIVERY'
            ? 'ORDER_DISPATCHED_HOLD_PRESCRIPTION_SUPERSEDED'
            : 'ORDER_HELD_PRESCRIPTION_SUPERSEDED',
        entityType: 'order',
        entityId: held.id,
        metadata: {
          newPrescriptionId: newRxId,
          newVersion: nextVersion,
          heldWhileStatus: held.status
        }
      });
    }

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'doctor',
      action: 'PRESCRIPTION_CORRECTION_ISSUED',
      entityType: 'prescription',
      entityId: newRxId,
      metadata: {
        consultationId: target.consultation_id,
        supersedesPrescriptionId: latest?.id ?? target.id,
        version: nextVersion,
        correctionReason: d.correctionReason
      }
    });

    res.status(201).json({ prescriptionId: newRxId, version: nextVersion });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// Explicitly block direct edits or deletes to issued prescriptions
prescriptionsRouter.put('/:id', requireAuth, (_req, res) => {
  res.status(405).json({
    error: 'Issued prescriptions cannot be edited; create a correction version instead.'
  });
});

prescriptionsRouter.patch('/:id', requireAuth, (_req, res) => {
  res.status(405).json({
    error: 'Issued prescriptions cannot be edited; create a correction version instead.'
  });
});

prescriptionsRouter.delete('/:id', requireAuth, (_req, res) => {
  res.status(405).json({
    error: 'Issued prescriptions cannot be deleted.'
  });
});

prescriptionsRouter.get('/', requireRole('patient', 'doctor'), async (req, res, next) => {
  try {
    const col = req.user!.role === 'doctor' ? 'p.doctor_user_id' : 'p.patient_user_id';
    const result = await pool.query(
      `SELECT
         p.id, p.consultation_id, p.version, p.is_latest, p.correction_reason,
         p.doctor_reg_snapshot, p.signed_at,
         doc.full_name AS doctor_name,
         fm.full_name AS patient_name
       FROM prescriptions p
       INNER JOIN users doc ON doc.id = p.doctor_user_id
       INNER JOIN family_members fm ON fm.id = p.family_member_id
       WHERE ${col} = $1
       ORDER BY p.signed_at DESC`,
      [req.user!.id]
    );
    res.json({ prescriptions: result.rows });
  } catch (err) {
    next(err);
  }
});

prescriptionsRouter.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid prescription id' });
      return;
    }

    const authz = await authorizePrescriptionRead(idCheck.data, req.user);
    if (authz.status !== 200 || !authz.row) {
      res.status(authz.status).json({ error: authz.error });
      return;
    }

    const rx = authz.row;
    const [itemsRes, versionsRes] = await Promise.all([
      pool.query(
        `SELECT pi.*, m.price_inr, m.requires_prescription, m.schedule_class
         FROM prescription_items pi
         INNER JOIN medicines m ON m.id = pi.medicine_id
         WHERE pi.prescription_id = $1
         ORDER BY pi.id ASC`,
        [idCheck.data]
      ),
      pool.query(
        `SELECT id, version, is_latest, signed_at, correction_reason
         FROM prescriptions
         WHERE consultation_id = $1
         ORDER BY version DESC`,
        [rx.consultation_id]
      )
    ]);

    res.json({
      prescription: rx,
      items: itemsRes.rows,
      versions: versionsRes.rows
    });
  } catch (err) {
    next(err);
  }
});

prescriptionsRouter.get('/:id/pdf', requireAuth, async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid prescription id' });
      return;
    }

    const authz = await authorizePrescriptionRead(idCheck.data, req.user);
    if (authz.status !== 200 || !authz.row) {
      res.status(authz.status).json({ error: authz.error });
      return;
    }

    const rx = authz.row as Record<string, unknown>;
    const itemsRes = await pool.query(
      `SELECT medicine_name_snapshot, salt_snapshot, strength_snapshot, dosage_form_snapshot,
              schedule_pattern, food_instruction, duration_days, quantity, notes
       FROM prescription_items
       WHERE prescription_id = $1
       ORDER BY id ASC`,
      [idCheck.data]
    );

    const pdfBuffer = await buildPrescriptionPdfBuffer({
      id: rx.id as string,
      version: Number(rx.version),
      is_latest: Boolean(rx.is_latest),
      correction_reason: (rx.correction_reason as string | null) ?? null,
      signed_at: rx.signed_at as string,
      doctor_name: rx.doctor_name as string,
      doctor_specialty: rx.doctor_specialty as string,
      doctor_reg_snapshot: rx.doctor_reg_snapshot as string,
      doctor_council: rx.doctor_council as string,
      patient_name: rx.patient_name as string,
      patient_age: Number(rx.patient_age),
      patient_sex: rx.patient_sex as string,
      general_advice: (rx.general_advice as string | null) ?? null,
      items: itemsRes.rows
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="ruralcare-rx-v${rx.version}.pdf"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});
