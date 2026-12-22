import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireRole } from '../middleware/rbac.js';
import { recordAudit } from '../services/audit.js';

export const adminRouter = Router();

const uuidSchema = z.string().uuid();

const verifyDoctorSchema = z.object({
  verificationStatus: z.enum(['VERIFIED', 'PENDING', 'SUSPENDED']),
  registrationNumber: z.string().trim().min(3).max(60).optional(),
  registrationCouncil: z.string().trim().min(3).max(120).optional(),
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

adminRouter.get('/audit-logs', async (_req, res, next) => {
  try {
    const logs = await pool.query(
      `SELECT al.id, al.actor_user_id, al.actor_role, al.action, al.entity_type, al.entity_id, al.metadata, al.created_at,
              u.full_name AS actor_name
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_user_id
       ORDER BY al.created_at DESC
       LIMIT 100`
    );
    res.json({ logs: logs.rows });
  } catch (err) {
    next(err);
  }
});
