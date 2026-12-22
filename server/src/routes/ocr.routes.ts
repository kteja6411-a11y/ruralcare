import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/rbac.js';
import { recordAudit } from '../services/audit.js';

export const ocrRouter = Router();

const CONFIRMED_LABEL_NOTICE = 'Text read from your label. Ask a pharmacist before ordering.';

const confirmOcrSchema = z.object({
  rawText: z.string().max(6000).default(''),
  confirmedText: z.string().trim().min(2, 'Please review and enter medicine label text').max(4000),
  userConfirmed: z.boolean(),
  confidence: z.coerce.number().min(0).max(100).optional(),
  sourceType: z.enum(['UPLOAD', 'CAMERA', 'DEMO_PRESET']).default('UPLOAD')
});

ocrRouter.use(requireAuth);

// User MUST explicitly confirm reviewed label text BEFORE saving.
// NEVER returns product matches, generic claims, or dosage suggestions.
ocrRouter.post('/confirm', async (req, res, next) => {
  try {
    const parsed = confirmOcrSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Valid confirmed medicine text is required before saving.',
        details: parsed.error.flatten().fieldErrors
      });
      return;
    }

    const d = parsed.data;
    if (d.userConfirmed !== true) {
      res.status(400).json({
        error:
          'Explicit user review and confirmation (userConfirmed: true) is required before saving a scan.'
      });
      return;
    }

    const lowConfidence =
      (typeof d.confidence === 'number' && d.confidence < 75) || d.confirmedText.trim().length < 5;

    const scanInsert = await pool.query<{ id: string; confirmed_at: string }>(
      `INSERT INTO ocr_scans (
         user_id, raw_text, confirmed_text, user_confirmed,
         matched_medicine_id, confidence_score, low_confidence, source_type
       )
       VALUES ($1, $2, $3, TRUE, NULL, $4, $5, $6)
       RETURNING id, confirmed_at`,
      [
        req.user!.id,
        d.rawText || d.confirmedText,
        d.confirmedText,
        d.confidence ?? null,
        lowConfidence,
        d.sourceType
      ]
    );

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'OCR_SCAN_CONFIRMED',
      entityType: 'ocr_scan',
      entityId: scanInsert.rows[0].id,
      metadata: {
        sourceType: d.sourceType,
        confidence: d.confidence ?? null,
        lowConfidence
      }
    });

    res.status(201).json({
      scan: {
        id: scanInsert.rows[0].id,
        confirmedText: d.confirmedText,
        confidence: d.confidence ?? null,
        lowConfidence,
        sourceType: d.sourceType,
        confirmedAt: scanInsert.rows[0].confirmed_at
      },
      dosageAdviceProvided: false,
      productMatchesProvided: false,
      genericClaimsProvided: false,
      safetyNotice: CONFIRMED_LABEL_NOTICE
    });
  } catch (err) {
    next(err);
  }
});

ocrRouter.get('/scans', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         id,
         confirmed_text,
         user_confirmed,
         confidence_score,
         low_confidence,
         source_type,
         confirmed_at
       FROM ocr_scans
       WHERE user_id = $1
       ORDER BY confirmed_at DESC
       LIMIT 20`,
      [req.user!.id]
    );
    res.json({ scans: result.rows });
  } catch (err) {
    next(err);
  }
});
