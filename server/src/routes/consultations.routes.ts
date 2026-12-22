import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireRole } from '../middleware/rbac.js';
import { recordAudit, recordSafetyEvent } from '../services/audit.js';

export const consultationsRouter = Router();

const uuidSchema = z.string().uuid();

const createConsultationSchema = z.object({
  doctorUserId: z.string().uuid(),
  familyMemberId: z.string().uuid(),
  callMode: z.enum(['VIDEO', 'AUDIO_ONLY']),
  screeningId: z.string().uuid(),
  consentId: z.string().uuid(),
  intakeNote: z.string().trim().max(300).optional().nullable(),
  scheduledFor: z.string().datetime().optional()
});

const updateStatusSchema = z.object({
  status: z.enum(['IN_PROGRESS', 'COMPLETED', 'CANCELLED']).optional(),
  callMode: z.enum(['VIDEO', 'AUDIO_ONLY']).optional()
});

consultationsRouter.post('/', requireRole('patient'), async (req, res, next) => {
  const parsed = createConsultationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Valid doctor, family profile, call mode, consent, and emergency screening are required',
      details: parsed.error.flatten().fieldErrors
    });
    return;
  }

  const d = parsed.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Server-side enforcement of pre-consult emergency screening
    const screeningRes = await client.query<{
      id: string;
      user_id: string;
      red_flags: string[];
      passed: boolean;
      consumed_at: Date | null;
      created_at: Date;
    }>(
      `SELECT id, user_id, red_flags, passed, consumed_at, created_at
       FROM emergency_screenings
       WHERE id = $1
       FOR UPDATE`,
      [d.screeningId]
    );

    const screening = screeningRes.rows[0];
    if (
      !screening ||
      screening.user_id !== req.user!.id ||
      !screening.passed ||
      screening.red_flags.length > 0 ||
      screening.consumed_at !== null ||
      Date.now() - new Date(screening.created_at).getTime() > 30 * 60 * 1000
    ) {
      await client.query('ROLLBACK');
      res.status(422).json({
        error: 'Valid unconsumed emergency screening is required before booking a consultation.'
      });
      return;
    }

    // 2. Verify explicit telemedicine consent record belongs to this patient
    const consentRes = await client.query<{
      id: string;
      user_id: string;
      consent_type: string;
      accepted: boolean;
    }>(
      `SELECT id, user_id, consent_type, accepted
       FROM consent_records
       WHERE id = $1`,
      [d.consentId]
    );
    const consent = consentRes.rows[0];
    if (
      !consent ||
      consent.user_id !== req.user!.id ||
      consent.consent_type !== 'TELEMEDICINE_CONSULT' ||
      !consent.accepted
    ) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'Accepted telemedicine consent record is required' });
      return;
    }

    // 3. Verify family member belongs to this patient
    const familyRes = await client.query<{ id: string; account_user_id: string }>(
      'SELECT id, account_user_id FROM family_members WHERE id = $1',
      [d.familyMemberId]
    );
    if (familyRes.rowCount === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Family member not found' });
      return;
    }
    if (familyRes.rows[0].account_user_id !== req.user!.id) {
      await client.query('ROLLBACK');
      res.status(403).json({ error: 'Forbidden: family member belongs to another account' });
      return;
    }

    // 4. Verify doctor exists, is active, and is Admin-VERIFIED
    const doctorRes = await client.query<{
      id: string;
      verification_status: string;
      is_active: boolean;
    }>(
      `SELECT u.id, u.is_active, dp.verification_status
       FROM users u
       INNER JOIN doctor_profiles dp ON dp.user_id = u.id
       WHERE u.id = $1 AND u.role = 'doctor'`,
      [d.doctorUserId]
    );
    const doctor = doctorRes.rows[0];
    if (!doctor || !doctor.is_active) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Doctor not found' });
      return;
    }
    if (doctor.verification_status !== 'VERIFIED') {
      await client.query('ROLLBACK');
      await recordSafetyEvent(req.user!.id, 'UNVERIFIED_DOCTOR_BLOCKED', {
        doctorUserId: d.doctorUserId,
        verificationStatus: doctor.verification_status
      });
      res.status(403).json({ error: 'Only Admin-verified doctors can accept consultations' });
      return;
    }

    // Consume screening token atomically
    await client.query('UPDATE emergency_screenings SET consumed_at = NOW() WHERE id = $1', [
      screening.id
    ]);

    const roomCode = `RC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const scheduledFor = d.scheduledFor ? new Date(d.scheduledFor) : new Date();

    const insertRes = await client.query(
      `INSERT INTO consultations (
         patient_user_id, family_member_id, doctor_user_id, consent_id,
         call_mode, scheduled_for, intake_note, emergency_screen_passed,
         emergency_screening_id, status, room_code
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, 'BOOKED', $9)
       RETURNING *`,
      [
        req.user!.id,
        d.familyMemberId,
        d.doctorUserId,
        d.consentId,
        d.callMode,
        scheduledFor,
        d.intakeNote?.trim() || null,
        screening.id,
        roomCode
      ]
    );

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'patient',
      action: 'CONSULTATION_BOOKED',
      entityType: 'consultation',
      entityId: insertRes.rows[0].id,
      metadata: {
        doctorUserId: d.doctorUserId,
        callMode: d.callMode,
        screeningId: screening.id
      }
    });

    res.status(201).json({ consultation: insertRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

consultationsRouter.get('/', requireRole('patient', 'doctor'), async (req, res, next) => {
  try {
    const isDoctor = req.user!.role === 'doctor';
    const filterCol = isDoctor ? 'c.doctor_user_id' : 'c.patient_user_id';

    const result = await pool.query(
      `SELECT
         c.id,
         c.patient_user_id,
         c.family_member_id,
         c.doctor_user_id,
         c.consent_id,
         c.call_mode,
         c.scheduled_for,
         c.intake_note,
         c.emergency_screen_passed,
         c.status,
         c.room_code,
         c.started_at,
         c.ended_at,
         c.created_at,
         doc.full_name AS doctor_name,
         dp.specialty AS doctor_specialty,
         dp.registration_number AS doctor_registration_number,
         dp.languages AS doctor_languages,
         pat.full_name AS patient_account_name,
         fm.full_name AS family_member_name,
         fm.relation AS family_member_relation,
         fm.age_years AS family_member_age,
         fm.sex AS family_member_sex,
         fm.preferred_language AS family_member_language,
         fm.allergies_notes AS family_member_allergies,
         (SELECT p.id FROM prescriptions p WHERE p.consultation_id = c.id AND p.is_latest = TRUE LIMIT 1) AS latest_prescription_id
       FROM consultations c
       INNER JOIN users doc ON doc.id = c.doctor_user_id
       INNER JOIN doctor_profiles dp ON dp.user_id = doc.id
       INNER JOIN users pat ON pat.id = c.patient_user_id
       INNER JOIN family_members fm ON fm.id = c.family_member_id
       WHERE ${filterCol} = $1
       ORDER BY
         CASE c.status
           WHEN 'IN_PROGRESS' THEN 0
           WHEN 'BOOKED' THEN 1
           WHEN 'COMPLETED' THEN 2
           ELSE 3
         END,
         c.created_at DESC`,
      [req.user!.id]
    );

    res.json({ consultations: result.rows });
  } catch (err) {
    next(err);
  }
});

consultationsRouter.get('/:id', requireRole('patient', 'doctor'), async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid consultation id' });
      return;
    }

    const result = await pool.query(
      `SELECT
         c.*,
         doc.full_name AS doctor_name,
         dp.specialty AS doctor_specialty,
         dp.registration_number AS doctor_registration_number,
         dp.languages AS doctor_languages,
         pat.full_name AS patient_account_name,
         fm.full_name AS family_member_name,
         fm.relation AS family_member_relation,
         fm.age_years AS family_member_age,
         fm.sex AS family_member_sex,
         fm.preferred_language AS family_member_language,
         fm.allergies_notes AS family_member_allergies,
         (SELECT p.id FROM prescriptions p WHERE p.consultation_id = c.id AND p.is_latest = TRUE LIMIT 1) AS latest_prescription_id
       FROM consultations c
       INNER JOIN users doc ON doc.id = c.doctor_user_id
       INNER JOIN doctor_profiles dp ON dp.user_id = doc.id
       INNER JOIN users pat ON pat.id = c.patient_user_id
       INNER JOIN family_members fm ON fm.id = c.family_member_id
       WHERE c.id = $1`,
      [idCheck.data]
    );

    const consultation = result.rows[0];
    if (!consultation) {
      res.status(404).json({ error: 'Consultation not found' });
      return;
    }

    const isParticipant =
      consultation.patient_user_id === req.user!.id ||
      consultation.doctor_user_id === req.user!.id;

    if (!isParticipant) {
      res.status(403).json({ error: 'Forbidden: you are not a participant in this consultation' });
      return;
    }

    res.json({ consultation });
  } catch (err) {
    next(err);
  }
});

consultationsRouter.patch(
  '/:id/status',
  requireRole('patient', 'doctor'),
  async (req, res, next) => {
    try {
      const idCheck = uuidSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        res.status(400).json({ error: 'Invalid consultation id' });
        return;
      }

      const parsed = updateStatusSchema.safeParse(req.body);
      if (!parsed.success || (!parsed.data.status && !parsed.data.callMode)) {
        res.status(400).json({ error: 'Provide status or callMode to update' });
        return;
      }

      const existingRes = await pool.query<{
        id: string;
        patient_user_id: string;
        doctor_user_id: string;
        status: string;
      }>(
        'SELECT id, patient_user_id, doctor_user_id, status FROM consultations WHERE id = $1',
        [idCheck.data]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Consultation not found' });
        return;
      }

      const isPatient = existing.patient_user_id === req.user!.id;
      const isDoctor = existing.doctor_user_id === req.user!.id;
      if (!isPatient && !isDoctor) {
        res.status(403).json({ error: 'Forbidden: not a participant in this consultation' });
        return;
      }

      const nextStatus = parsed.data.status ?? existing.status;
      if (parsed.data.status === 'COMPLETED' && !isDoctor) {
        res.status(403).json({ error: 'Only the assigned doctor can complete a consultation' });
        return;
      }

      const setStarted = parsed.data.status === 'IN_PROGRESS';
      const setEnded = parsed.data.status === 'COMPLETED';

      const updated = await pool.query(
        `UPDATE consultations
         SET
           status = $1,
           call_mode = COALESCE($2, call_mode),
           started_at = CASE WHEN $3::boolean AND started_at IS NULL THEN NOW() ELSE started_at END,
           ended_at = CASE WHEN $4::boolean THEN NOW() ELSE ended_at END
         WHERE id = $5
         RETURNING *`,
        [nextStatus, parsed.data.callMode ?? null, setStarted, setEnded, idCheck.data]
      );

      await recordAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'CONSULTATION_UPDATED',
        entityType: 'consultation',
        entityId: idCheck.data,
        metadata: { status: nextStatus, callMode: parsed.data.callMode ?? null }
      });

      res.json({ consultation: updated.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);
