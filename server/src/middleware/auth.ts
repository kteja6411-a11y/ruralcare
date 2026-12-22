import type { NextFunction, Request, Response } from 'express';
import { pool } from '../db/pool.js';
import {
  type SupportedLanguage,
  type UserRole,
  verifySessionToken
} from '../services/crypto.js';

export const SESSION_COOKIE_NAME = 'rc_session';

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: UserRole;
  preferredLanguage: SupportedLanguage;
  isDemo: boolean;
  doctorProfile?: {
    specialty: string;
    languages: string[];
    registrationNumber: string;
    registrationCouncil: string;
    verificationStatus: 'PENDING' | 'VERIFIED' | 'SUSPENDED';
    consultationFeeInr: number;
  } | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export async function attachUser(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;

    const token = cookieToken || bearerToken;
    if (!token) {
      return next();
    }

    const payload = verifySessionToken(token);
    if (!payload) {
      return next();
    }

    const userRes = await pool.query<{
      id: string;
      full_name: string;
      phone: string;
      email: string | null;
      role: UserRole;
      preferred_language: SupportedLanguage;
      is_active: boolean;
      is_demo: boolean;
    }>(
      `SELECT id, full_name, phone, email, role, preferred_language, is_active, is_demo
       FROM users
       WHERE id = $1`,
      [payload.sub]
    );

    const row = userRes.rows[0];
    if (!row || !row.is_active) {
      return next();
    }

    let doctorProfile: AuthenticatedUser['doctorProfile'] = null;
    if (row.role === 'doctor') {
      const docRes = await pool.query<{
        specialty: string;
        languages: string[];
        registration_number: string;
        registration_council: string;
        verification_status: 'PENDING' | 'VERIFIED' | 'SUSPENDED';
        consultation_fee_inr: number;
      }>(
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

    req.user = {
      id: row.id,
      fullName: row.full_name,
      phone: row.phone,
      email: row.email,
      role: row.role,
      preferredLanguage: row.preferred_language,
      isDemo: row.is_demo,
      doctorProfile
    };

    next();
  } catch (err) {
    next(err);
  }
}
