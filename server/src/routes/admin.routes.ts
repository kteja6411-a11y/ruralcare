import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireRole } from '../middleware/rbac.js';
import { recordAudit, sanitizeForReadOnlyLog } from '../services/audit.js';
import { reissueLockedOrderOtp } from '../services/otpReissue.js';

export const adminRouter = Router();

const uuidSchema = z.string().uuid();

const verifyDoctorSchema = z.object({
  verificationStatus: z.enum(['VERIFIED', 'PENDING', 'SUSPENDED']),
  registrationNumber: z.string().trim().min(3).max(60).optional(),
  registrationCouncil: z.string().trim().min(3).max(120).optional(),
  note: z.string().trim().max(300).optional()
});

const reissueOtpSchema = z.object({
  reason: z.string().trim().min(3, 'Reason is required').max(300)
});

const scheduleClassEnum = z.enum(['OTC', 'H', 'H1', 'X', 'NARCOTIC', 'PSYCHOTROPIC']);

const updateScheduleSchema = z.object({
  scheduleClass: scheduleClassEnum,
  reason: z.string().trim().min(3, 'A reason is required to change a medicine schedule').max(300)
});

const createMedicineSchema = z.object({
  brandName: z.string().trim().min(2).max(120),
  saltComposition: z.string().trim().min(2).max(120),
  strength: z.string().trim().min(1).max(60),
  dosageForm: z.string().trim().min(2).max(60),
  isGeneric: z.boolean().default(false),
  scheduleClass: scheduleClassEnum,
  priceInr: z.coerce.number().min(0).max(50000),
  stockQty: z.coerce.number().int().min(0).max(100000)
});

const updateMedicineMetaSchema = z.object({
  priceInr: z.coerce.number().min(0).max(50000).optional(),
  stockQty: z.coerce.number().int().min(0).max(100000).optional(),
  isActive: z.boolean().optional()
});

const updateUserStatusSchema = z.object({
  isActive: z.boolean(),
  note: z.string().trim().max(300).optional()
});

adminRouter.use(requireRole('admin'));

adminRouter.get('/users', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         u.id,
         u.full_name,
         u.phone,
         u.email,
         u.role,
         u.preferred_language,
         u.is_active,
         u.is_demo,
         u.created_at,
         dp.specialty,
         dp.languages,
         dp.registration_number,
         dp.registration_council,
         dp.verification_status,
         dp.verified_at,
         dp.consultation_fee_inr
       FROM users u
       LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
       ORDER BY u.role ASC, u.created_at ASC`
    );
    res.json({ users: result.rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/doctors', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         u.id,
         u.full_name,
         u.phone,
         u.email,
         u.is_active,
         u.is_demo,
         dp.specialty,
         dp.languages,
         dp.registration_number,
         dp.registration_council,
         dp.verification_status,
         dp.verified_by,
         dp.verified_at,
         dp.consultation_fee_inr,
         verifier.full_name AS verified_by_name
       FROM users u
       INNER JOIN doctor_profiles dp ON dp.user_id = u.id
       LEFT JOIN users verifier ON verifier.id = dp.verified_by
       WHERE u.role = 'doctor'
       ORDER BY
         CASE dp.verification_status
           WHEN 'PENDING' THEN 0
           WHEN 'VERIFIED' THEN 1
           ELSE 2
         END,
         u.created_at ASC`
    );
    res.json({ doctors: result.rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/doctors/:userId/verify', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.userId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid doctor userId' });
      return;
    }

    const parsed = verifyDoctorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification payload', details: parsed.error.flatten().fieldErrors });
      return;
    }

    const existing = await pool.query<{
      user_id: string;
      verification_status: string;
      registration_number: string;
      registration_council: string;
    }>(
      `SELECT dp.user_id, dp.verification_status, dp.registration_number, dp.registration_council
       FROM doctor_profiles dp
       INNER JOIN users u ON u.id = dp.user_id
       WHERE dp.user_id = $1 AND u.role = 'doctor'`,
      [idCheck.data]
    );

    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Doctor profile not found' });
      return;
    }

    const nextRegNo = parsed.data.registrationNumber ?? existing.rows[0].registration_number;
    const nextCouncil = parsed.data.registrationCouncil ?? existing.rows[0].registration_council;

    if (parsed.data.verificationStatus === 'VERIFIED' && (!nextRegNo || nextRegNo.trim().length < 3)) {
      res.status(400).json({ error: 'Valid registration number is required to verify a doctor' });
      return;
    }

    const isVerified = parsed.data.verificationStatus === 'VERIFIED';
    const verifiedByValue = isVerified ? req.user!.id : null;
    const verifiedAtValue = isVerified ? new Date() : null;

    const updated = await pool.query(
      `UPDATE doctor_profiles
       SET
         verification_status = $1,
         registration_number = $2,
         registration_council = $3,
         verified_by = $4::uuid,
         verified_at = $5::timestamptz
       WHERE user_id = $6::uuid
       RETURNING user_id, specialty, languages, registration_number, registration_council, verification_status, verified_by, verified_at, consultation_fee_inr`,
      [
        parsed.data.verificationStatus,
        nextRegNo,
        nextCouncil,
        verifiedByValue,
        verifiedAtValue,
        idCheck.data
      ]
    );

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'DOCTOR_VERIFICATION_UPDATED',
      entityType: 'doctor_profile',
      entityId: idCheck.data,
      metadata: {
        previousStatus: existing.rows[0].verification_status,
        newStatus: parsed.data.verificationStatus,
        registrationNumber: nextRegNo,
        note: parsed.data.note ?? null
      }
    });

    res.json({ doctorProfile: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/orders', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         o.id, o.order_number, o.status, o.is_rx_on_hold, o.post_dispatch_hold,
         o.otp_attempts, o.otp_reissued_at, o.otp_reissue_reason,
         o.payment_method, o.payment_status, o.total_inr, o.created_at,
         pat.full_name AS patient_name,
         rider.full_name AS rider_name
       FROM orders o
       INNER JOIN users pat ON pat.id = o.patient_user_id
       LEFT JOIN users rider ON rider.id = o.rider_user_id
       ORDER BY
         CASE WHEN o.otp_attempts >= 5 AND o.status = 'OUT_FOR_DELIVERY' THEN 0 ELSE 1 END,
         o.created_at DESC
       LIMIT 100`
    );
    res.json({ orders: result.rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/orders/:id/reissue-otp', async (req, res, next) => {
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
      actorRole: 'admin',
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

adminRouter.patch('/users/:userId/status', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.userId);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid user id' });
      return;
    }

    const parsed = updateUserStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user status payload' });
      return;
    }

    if (idCheck.data === req.user!.id && !parsed.data.isActive) {
      res.status(400).json({ error: 'Admin cannot deactivate their own active account' });
      return;
    }

    const existing = await pool.query<{ id: string; role: string; is_active: boolean; full_name: string }>(
      'SELECT id, role, is_active, full_name FROM users WHERE id = $1',
      [idCheck.data]
    );
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const updated = await pool.query(
      'UPDATE users SET is_active = $1 WHERE id = $2 RETURNING id, full_name, role, is_active',
      [parsed.data.isActive, idCheck.data]
    );

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'USER_ACTIVE_STATUS_UPDATED',
      entityType: 'user',
      entityId: idCheck.data,
      metadata: {
        targetRole: existing.rows[0].role,
        previousActive: existing.rows[0].is_active,
        newActive: parsed.data.isActive,
        note: parsed.data.note ?? null
      }
    });

    res.json({ user: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/medicines', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         id, brand_name, salt_composition, strength, dosage_form,
         is_generic, requires_prescription, schedule_class,
         is_blocked_controlled, price_inr, stock_qty, is_active, created_at
       FROM medicines
       ORDER BY is_blocked_controlled ASC, schedule_class ASC, brand_name ASC`
    );
    res.json({ medicines: result.rows });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/medicines', async (req, res, next) => {
  try {
    const parsed = createMedicineSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid medicine payload', details: parsed.error.flatten().fieldErrors });
      return;
    }
    const d = parsed.data;
    const requiresRx = d.scheduleClass !== 'OTC';
    const price = ['X', 'NARCOTIC', 'PSYCHOTROPIC'].includes(d.scheduleClass) ? 0 : d.priceInr;
    const stock = ['X', 'NARCOTIC', 'PSYCHOTROPIC'].includes(d.scheduleClass) ? 0 : d.stockQty;

    const inserted = await pool.query(
      `INSERT INTO medicines (
         brand_name, salt_composition, strength, dosage_form,
         is_generic, requires_prescription, schedule_class, price_inr, stock_qty
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, brand_name, salt_composition, strength, dosage_form,
                 is_generic, requires_prescription, schedule_class,
                 is_blocked_controlled, price_inr, stock_qty, is_active`,
      [
        d.brandName,
        d.saltComposition,
        d.strength,
        d.dosageForm,
        d.isGeneric,
        requiresRx,
        d.scheduleClass,
        price.toFixed(2),
        stock
      ]
    );

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'MEDICINE_CREATED_BY_ADMIN',
      entityType: 'medicine',
      entityId: inserted.rows[0].id,
      metadata: {
        brandName: d.brandName,
        scheduleClass: d.scheduleClass,
        requiresPrescription: requiresRx
      }
    });

    res.status(201).json({ medicine: inserted.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ONLY Admin can change medicine schedules; every change updates requires_prescription and is audited
adminRouter.patch('/medicines/:id/schedule', async (req, res, next) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ error: 'Invalid medicine id' });
    return;
  }

  const parsed = updateScheduleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Valid scheduleClass and reason (3+ chars) are required',
      details: parsed.error.flatten().fieldErrors
    });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const prevRes = await client.query<{
      id: string;
      brand_name: string;
      schedule_class: string;
      requires_prescription: boolean;
    }>(
      'SELECT id, brand_name, schedule_class, requires_prescription FROM medicines WHERE id = $1 FOR UPDATE',
      [idCheck.data]
    );
    const prev = prevRes.rows[0];
    if (!prev) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Medicine not found' });
      return;
    }

    const nextSchedule = parsed.data.scheduleClass;
    const nextRequiresRx = nextSchedule !== 'OTC';

    const updated = await client.query(
      `UPDATE medicines
       SET schedule_class = $1,
           requires_prescription = $2
       WHERE id = $3
       RETURNING id, brand_name, salt_composition, strength, dosage_form,
                 is_generic, requires_prescription, schedule_class,
                 is_blocked_controlled, price_inr, stock_qty, is_active`,
      [nextSchedule, nextRequiresRx, prev.id]
    );

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'MEDICINE_SCHEDULE_CHANGED',
      entityType: 'medicine',
      entityId: prev.id,
      metadata: {
        brandName: prev.brand_name,
        previousScheduleClass: prev.schedule_class,
        newScheduleClass: nextSchedule,
        previousRequiresPrescription: prev.requires_prescription,
        newRequiresPrescription: nextRequiresRx,
        reason: parsed.data.reason
      }
    });

    res.json({ medicine: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

adminRouter.patch('/medicines/:id', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid medicine id' });
      return;
    }
    const parsed = updateMedicineMetaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid medicine update payload' });
      return;
    }

    const existing = await pool.query<{
      id: string;
      brand_name: string;
      price_inr: string;
      stock_qty: number;
      is_active: boolean;
    }>('SELECT id, brand_name, price_inr, stock_qty, is_active FROM medicines WHERE id = $1', [
      idCheck.data
    ]);
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Medicine not found' });
      return;
    }
    const row = existing.rows[0];
    const nextPrice =
      parsed.data.priceInr !== undefined ? parsed.data.priceInr.toFixed(2) : row.price_inr;
    const nextStock = parsed.data.stockQty ?? row.stock_qty;
    const nextActive = parsed.data.isActive ?? row.is_active;

    const updated = await pool.query(
      `UPDATE medicines
       SET price_inr = $1, stock_qty = $2, is_active = $3
       WHERE id = $4
       RETURNING id, brand_name, salt_composition, strength, dosage_form,
                 is_generic, requires_prescription, schedule_class,
                 is_blocked_controlled, price_inr, stock_qty, is_active`,
      [nextPrice, nextStock, nextActive, row.id]
    );

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'admin',
      action: 'MEDICINE_UPDATED_BY_ADMIN',
      entityType: 'medicine',
      entityId: row.id,
      metadata: {
        brandName: row.brand_name,
        priceInr: nextPrice,
        stockQty: nextStock,
        isActive: nextActive
      }
    });

    res.json({ medicine: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/audit-logs', async (req, res, next) => {
  try {
    const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const params: unknown[] = [];
    const whereClause = actionFilter ? `WHERE al.action ILIKE $1` : '';
    if (actionFilter) params.push(`%${actionFilter}%`);

    const logs = await pool.query(
      `SELECT al.id, al.actor_user_id, al.actor_role, al.action, al.entity_type, al.entity_id, al.metadata, al.created_at,
              u.full_name AS actor_name
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_user_id
       ${whereClause}
       ORDER BY al.created_at DESC
       LIMIT 150`,
      params
    );

    const sanitizedLogs = logs.rows.map((row) => ({
      ...row,
      metadata: sanitizeForReadOnlyLog(row.metadata)
    }));
    res.json({ logs: sanitizedLogs, readOnly: true });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/safety-events', async (req, res, next) => {
  try {
    const eventFilter = typeof req.query.eventType === 'string' ? req.query.eventType.trim() : '';
    const params: unknown[] = [];
    const whereClause = eventFilter ? `WHERE se.event_type = $1` : '';
    if (eventFilter) params.push(eventFilter);

    const events = await pool.query(
      `SELECT se.id, se.user_id, se.event_type, se.details, se.created_at,
              u.full_name AS user_name, u.role AS user_role
       FROM safety_events se
       LEFT JOIN users u ON u.id = se.user_id
       ${whereClause}
       ORDER BY se.created_at DESC
       LIMIT 150`,
      params
    );

    const sanitizedEvents = events.rows.map((row) => ({
      ...row,
      details: sanitizeForReadOnlyLog(row.details)
    }));
    res.json({ events: sanitizedEvents, readOnly: true });
  } catch (err) {
    next(err);
  }
});

adminRouter.all('/audit-logs*', (_req, res) => {
  res.status(405).json({ error: 'Audit logs are strictly read-only and cannot be modified or deleted.' });
});

adminRouter.all('/safety-events*', (_req, res) => {
  res.status(405).json({ error: 'Safety logs are strictly read-only and cannot be modified or deleted.' });
});
