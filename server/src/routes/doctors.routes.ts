import { Router } from 'express';
import { pool } from '../db/pool.js';

export const doctorsRouter = Router();

// Only VERIFIED and active doctors are visible to patients
doctorsRouter.get('/', async (req, res, next) => {
  try {
    const language = typeof req.query.language === 'string' ? req.query.language.trim() : '';
    const specialty = typeof req.query.specialty === 'string' ? req.query.specialty.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const params: unknown[] = [];
    const conditions = ["u.role = 'doctor'", 'u.is_active = TRUE', "dp.verification_status = 'VERIFIED'"];

    if (language) {
      params.push(language);
      conditions.push(`$${params.length} = ANY(dp.languages)`);
    }
    if (specialty) {
      params.push(`%${specialty}%`);
      conditions.push(`dp.specialty ILIKE $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      conditions.push(
        `(u.full_name ILIKE $${params.length} OR dp.specialty ILIKE $${params.length} OR dp.registration_number ILIKE $${params.length})`
      );
    }

    const result = await pool.query(
      `SELECT
         u.id,
         u.full_name,
         u.is_demo,
         dp.specialty,
         dp.languages,
         dp.registration_number,
         dp.registration_council,
         dp.verification_status,
         dp.consultation_fee_inr
       FROM users u
       INNER JOIN doctor_profiles dp ON dp.user_id = u.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY u.created_at ASC`,
      params
    );

    res.json({ doctors: result.rows });
  } catch (err) {
    next(err);
  }
});
