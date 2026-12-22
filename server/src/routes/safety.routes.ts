import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireRole } from '../middleware/rbac.js';
import { recordAudit, recordSafetyEvent } from '../services/audit.js';

export const safetyRouter = Router();

const EMERGENCY_FLAGS = [
  'chest_pain',
  'severe_breathing',
  'heavy_bleeding',
  'unconscious_seizure',
  'severe_burn_poison'
] as const;

const emergencyCheckSchema = z.object({
  redFlags: z.array(z.enum(EMERGENCY_FLAGS)).default([]),
  confirmedNoEmergency: z.boolean().default(false)
});

// Enforces pre-consult emergency red-flag check without diagnosis or medicine suggestions
safetyRouter.post('/emergency-check', requireRole('patient'), async (req, res, next) => {
  try {
    const parsed = emergencyCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid emergency screening payload' });
      return;
    }

    const { redFlags, confirmedNoEmergency } = parsed.data;

    if (redFlags.length > 0) {
      await pool.query(
        `INSERT INTO emergency_screenings (user_id, red_flags, passed)
         VALUES ($1, $2, FALSE)`,
        [req.user!.id, redFlags]
      );

      await recordSafetyEvent(req.user!.id, 'EMERGENCY_108_TRIGGERED', { redFlags });
      await recordAudit({
        actorUserId: req.user!.id,
        actorRole: 'patient',
        action: 'EMERGENCY_108_TRIGGERED',
        entityType: 'emergency_screening',
        metadata: { redFlags }
      });

      res.status(200).json({
        passed: false,
        emergencyAction: 'CALL_108',
        screeningId: null,
        message: 'Emergency warning signs selected. Stop booking and call 108 immediately.'
      });
      return;
    }

    if (!confirmedNoEmergency) {
      res.status(400).json({
        error: 'Please confirm none of the emergency warning signs apply before continuing.'
      });
      return;
    }

    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO emergency_screenings (user_id, red_flags, passed)
       VALUES ($1, ARRAY[]::TEXT[], TRUE)
       RETURNING id`,
      [req.user!.id]
    );

    res.status(201).json({
      passed: true,
      emergencyAction: null,
      screeningId: inserted.rows[0].id
    });
  } catch (err) {
    next(err);
  }
});
