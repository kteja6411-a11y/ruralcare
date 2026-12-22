import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { requireRole } from '../middleware/rbac.js';
import { recordAudit } from '../services/audit.js';

export const familyRouter = Router();

const uuidSchema = z.string().uuid();

const createFamilySchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  relation: z.enum(['spouse', 'child', 'parent', 'other']),
  ageYears: z.coerce.number().int().min(0).max(120),
  sex: z.enum(['female', 'male', 'other']),
  preferredLanguage: z.enum(['en', 'hi', 'te', 'ta', 'ml', 'kn']).default('en'),
  allergiesNotes: z.string().trim().max(400).optional().nullable()
});

const updateFamilySchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  relation: z.enum(['self', 'spouse', 'child', 'parent', 'other']).optional(),
  ageYears: z.coerce.number().int().min(0).max(120).optional(),
  sex: z.enum(['female', 'male', 'other']).optional(),
  preferredLanguage: z.enum(['en', 'hi', 'te', 'ta', 'ml', 'kn']).optional(),
  allergiesNotes: z.string().trim().max(400).optional().nullable()
});

familyRouter.use(requireRole('patient'));

familyRouter.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, account_user_id, full_name, relation, age_years, sex, preferred_language, allergies_notes, created_at
       FROM family_members
       WHERE account_user_id = $1
       ORDER BY (relation = 'self') DESC, created_at ASC`,
      [req.user!.id]
    );
    res.json({ members: result.rows });
  } catch (err) {
    next(err);
  }
});

familyRouter.post('/', async (req, res, next) => {
  try {
    const parsed = createFamilySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid family member details', details: parsed.error.flatten().fieldErrors });
      return;
    }

    const d = parsed.data;
    const result = await pool.query(
      `INSERT INTO family_members (account_user_id, full_name, relation, age_years, sex, preferred_language, allergies_notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, account_user_id, full_name, relation, age_years, sex, preferred_language, allergies_notes, created_at`,
      [req.user!.id, d.fullName, d.relation, d.ageYears, d.sex, d.preferredLanguage, d.allergiesNotes || null]
    );

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'patient',
      action: 'FAMILY_MEMBER_ADDED',
      entityType: 'family_member',
      entityId: result.rows[0].id
    });

    res.status(201).json({ member: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

familyRouter.patch('/:id', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid family member id' });
      return;
    }

    const existing = await pool.query<{ id: string; account_user_id: string; relation: string }>(
      'SELECT id, account_user_id, relation FROM family_members WHERE id = $1',
      [idCheck.data]
    );
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Family member not found' });
      return;
    }
    if (existing.rows[0].account_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot modify another user family member' });
      return;
    }

    const parsed = updateFamilySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update payload', details: parsed.error.flatten().fieldErrors });
      return;
    }

    const d = parsed.data;
    // Prevent changing a 'self' record away from 'self' or turning another member into 'self'
    if (d.relation && existing.rows[0].relation === 'self' && d.relation !== 'self') {
      res.status(400).json({ error: 'Cannot change relation of primary self profile' });
      return;
    }
    if (d.relation === 'self' && existing.rows[0].relation !== 'self') {
      res.status(400).json({ error: 'Cannot assign relation self to secondary profile' });
      return;
    }

    const updated = await pool.query(
      `UPDATE family_members
       SET
         full_name = COALESCE($1, full_name),
         relation = COALESCE($2, relation),
         age_years = COALESCE($3, age_years),
         sex = COALESCE($4, sex),
         preferred_language = COALESCE($5, preferred_language),
         allergies_notes = CASE WHEN $6::boolean THEN $7::text ELSE allergies_notes END
       WHERE id = $8 AND account_user_id = $9
       RETURNING id, account_user_id, full_name, relation, age_years, sex, preferred_language, allergies_notes, created_at`,
      [
        d.fullName ?? null,
        d.relation ?? null,
        d.ageYears ?? null,
        d.sex ?? null,
        d.preferredLanguage ?? null,
        d.allergiesNotes !== undefined,
        d.allergiesNotes ?? null,
        idCheck.data,
        req.user!.id
      ]
    );

    res.json({ member: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

familyRouter.delete('/:id', async (req, res, next) => {
  try {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid family member id' });
      return;
    }

    const existing = await pool.query<{ id: string; account_user_id: string; relation: string }>(
      'SELECT id, account_user_id, relation FROM family_members WHERE id = $1',
      [idCheck.data]
    );
    if (existing.rowCount === 0) {
      res.status(404).json({ error: 'Family member not found' });
      return;
    }
    if (existing.rows[0].account_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot delete another user family member' });
      return;
    }
    if (existing.rows[0].relation === 'self') {
      res.status(400).json({ error: 'Cannot delete primary self profile' });
      return;
    }

    await pool.query('DELETE FROM family_members WHERE id = $1 AND account_user_id = $2', [
      idCheck.data,
      req.user!.id
    ]);

    await recordAudit({
      actorUserId: req.user!.id,
      actorRole: 'patient',
      action: 'FAMILY_MEMBER_DELETED',
      entityType: 'family_member',
      entityId: idCheck.data
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
