import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/rbac.js';
import { recordAudit } from '../services/audit.js';

export const consentsRouter = Router();

const createConsentSchema = z.object({
  consentType: z.enum(['TELEMEDICINE_CONSULT', 'PRESCRIPTION_ORDER', 'OCR_SCAN', 'DATA_PRIVACY']),
  consentVersion: z.string().trim().min(1).max(20).default('v1.0'),
  language: z.enum(['en', 'hi', 'te', 'ta', 'ml', 'kn']).default('en'),
  accepted: z.literal(true)
});

consentsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, consent_type, consent_version, language, accepted, accepted_at
       FROM consent_records
       WHERE user_id = $1
       ORDER BY accepted_at DESC
       LIMIT 50`,
      [req.user!.id]
    );
    res.json({ consents: result.rows });
  } catch (err) {
    next(err);
  }
});

consentsRouter.post('/', requireAuth, async (req, res, next) => {
  try {
    const parsed = createConsentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid accepted consent is required' });
      return;
    }

    const { consentType, consentVersion, language, accepted } = parsed.data;
    const result = await pool.query(
      `INSERT INTO consent_records (user_id, consent_type, consent_version, language, accepted, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, consent_type, consent_version, language, accepted, accepted_at`,
      [req.user!.id, consentType, consentVersion, language, accepted, req.ip ?? null]
    );

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'CONSENT_RECORDED',
      entityType: 'consent_record',
      entityId: result.rows[0].id,
      metadata: { consentType, consentVersion, language }
    });

    res.status(201).json({ consent: result.rows[0] });
  } catch (err) {
    next(err);
  }
});
