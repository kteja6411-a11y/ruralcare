import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/rbac.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';
import { recordAudit } from '../services/audit.js';
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  type SupportedLanguage
} from '../services/crypto.js';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 500 : 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' }
});

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/, 'Valid phone number required'),
  email: z.string().trim().email().optional().or(z.literal('')),
  password: z.string().min(8).max(128),
  ageYears: z.coerce.number().int().min(0).max(120).default(30),
  sex: z.enum(['female', 'male', 'other']).default('female'),
  preferredLanguage: z.enum(['en', 'hi', 'te', 'ta', 'ml', 'kn']).default('en'),
  acceptPrivacyConsent: z.literal(true, {
    errorMap: () => ({ message: 'Privacy consent is required to register' })
  })
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3),
  password: z.string().min(1)
});

const languageSchema = z.object({
  language: z.enum(['en', 'hi', 'te', 'ta', 'ml', 'kn'])
});

function isHttpsRequest(req: import('express').Request): boolean {
  return (
    env.NODE_ENV === 'production' &&
    (req.secure || req.headers['x-forwarded-proto'] === 'https')
  );
}

function setSessionCookie(
  req: import('express').Request,
  res: import('express').Response,
  token: string
): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/'
  });
}

authRouter.post('/register', authLimiter, async (req, res, next) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten().fieldErrors });
    return;
  }

  const data = parsed.data;
  const emailValue = data.email ? data.email.toLowerCase() : null;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const conflict = await client.query(
      'SELECT id FROM users WHERE phone = $1 OR ($2::text IS NOT NULL AND email = $2)',
      [data.phone, emailValue]
    );
    if (conflict.rowCount && conflict.rowCount > 0) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: 'An account with this phone or email already exists' });
      return;
    }

    const passwordHash = await hashPassword(data.password);
    // Public registration is strictly locked to 'patient' role
    const userInsert = await client.query<{
      id: string;
      full_name: string;
      phone: string;
      email: string | null;
      role: 'patient';
      preferred_language: SupportedLanguage;
      is_demo: boolean;
    }>(
      `INSERT INTO users (full_name, phone, email, password_hash, role, preferred_language, is_demo)
       VALUES ($1, $2, $3, $4, 'patient', $5, TRUE)
       RETURNING id, full_name, phone, email, role, preferred_language, is_demo`,
      [data.fullName, data.phone, emailValue, passwordHash, data.preferredLanguage]
    );

    const user = userInsert.rows[0];

    await client.query(
      `INSERT INTO family_members (account_user_id, full_name, relation, age_years, sex, preferred_language)
       VALUES ($1, $2, 'self', $3, $4, $5)`,
      [user.id, user.full_name, data.ageYears, data.sex, data.preferredLanguage]
    );

    await client.query(
      `INSERT INTO consent_records (user_id, consent_type, consent_version, language, accepted, ip_address)
       VALUES ($1, 'DATA_PRIVACY', 'v1.0', $2, TRUE, $3)`,
      [user.id, data.preferredLanguage, req.ip ?? null]
    );

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: user.id,
      actorRole: 'patient',
      action: 'PATIENT_REGISTERED',
      entityType: 'user',
      entityId: user.id
    });

    const token = signSessionToken({ sub: user.id, role: 'patient' });
    setSessionCookie(req, res, token);

    res.status(201).json({
      user: {
        id: user.id,
        fullName: user.full_name,
        phone: user.phone,
        email: user.email,
        role: user.role,
        preferredLanguage: user.preferred_language,
        isDemo: user.is_demo,
        doctorProfile: null
      }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

authRouter.post('/login', authLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Identifier and password are required' });
      return;
    }

    const identifier = parsed.data.identifier;
    const userRes = await pool.query<{
      id: string;
      full_name: string;
      phone: string;
      email: string | null;
      password_hash: string;
      role: 'patient' | 'doctor' | 'pharmacist' | 'rider' | 'admin';
      preferred_language: SupportedLanguage;
      is_active: boolean;
      is_demo: boolean;
    }>(
      `SELECT id, full_name, phone, email, password_hash, role, preferred_language, is_active, is_demo
       FROM users
       WHERE LOWER(email) = LOWER($1) OR phone = $1
       LIMIT 1`,
      [identifier]
    );

    const row = userRes.rows[0];
    if (!row || !row.is_active) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    const valid = await verifyPassword(parsed.data.password, row.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    let doctorProfile = null;
    if (row.role === 'doctor') {
      const docRes = await pool.query(
        `SELECT specialty, languages, registration_number, registration_council, verification_status, consultation_fee_inr
         FROM doctor_profiles
         WHERE user_id = $1`,
        [row.id]
      );
      if (docRes.rows[0]) {
        const d = docRes.rows[0];
        doctorProfile = {
          specialty: d.specialty,
          languages: d.languages,
          registrationNumber: d.registration_number,
          registrationCouncil: d.registration_council,
          verificationStatus: d.verification_status,
          consultationFeeInr: d.consultation_fee_inr
        };
      }
    }

    const token = signSessionToken({ sub: row.id, role: row.role });
    setSessionCookie(req, res, token);

    await recordAudit({
      actorUserId: row.id,
      actorRole: row.role,
      action: 'USER_LOGGED_IN',
      entityType: 'user',
      entityId: row.id
    });

    res.json({
      user: {
        id: row.id,
        fullName: row.full_name,
        phone: row.phone,
        email: row.email,
        role: row.role,
        preferredLanguage: row.preferred_language,
        isDemo: row.is_demo,
        doctorProfile
      }
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(req),
    path: '/'
  });
  res.json({ ok: true });
});

authRouter.get('/me', (req, res) => {
  if (!req.user) {
    res.json({ user: null });
    return;
  }
  res.json({ user: req.user });
});

authRouter.patch('/language', requireAuth, async (req, res, next) => {
  try {
    const parsed = languageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid language selection' });
      return;
    }

    await pool.query('UPDATE users SET preferred_language = $1 WHERE id = $2', [
      parsed.data.language,
      req.user!.id
    ]);

    res.json({ preferredLanguage: parsed.data.language });
  } catch (err) {
    next(err);
  }
});
