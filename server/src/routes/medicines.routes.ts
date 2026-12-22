import { Router } from 'express';
import { pool } from '../db/pool.js';

export const medicinesRouter = Router();

medicinesRouter.get('/', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const filter = typeof req.query.filter === 'string' ? req.query.filter.trim() : 'all';

    const params: unknown[] = [];
    const conditions = ['is_active = TRUE'];

    if (q) {
      params.push(`%${q}%`);
      conditions.push(`(brand_name ILIKE $${params.length} OR salt_composition ILIKE $${params.length})`);
    }
    if (filter === 'otc') {
      conditions.push('requires_prescription = FALSE AND is_blocked_controlled = FALSE');
    } else if (filter === 'rx') {
      conditions.push('requires_prescription = TRUE AND is_blocked_controlled = FALSE');
    }

    const result = await pool.query(
      `SELECT
         id,
         brand_name,
         salt_composition,
         strength,
         dosage_form,
         is_generic,
         requires_prescription,
         schedule_class,
         is_blocked_controlled,
         price_inr,
         stock_qty
       FROM medicines
       WHERE ${conditions.join(' AND ')}
       ORDER BY is_blocked_controlled ASC, requires_prescription ASC, brand_name ASC`,
      params
    );

    res.json({ medicines: result.rows });
  } catch (err) {
    next(err);
  }
});

medicinesRouter.all('*', (_req, res) => {
  res.status(403).json({
    error: 'Forbidden: only Admin users can modify the medicine catalogue or schedule classes.'
  });
});
