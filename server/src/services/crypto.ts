import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export type UserRole = 'patient' | 'doctor' | 'pharmacist' | 'rider' | 'admin';
export type SupportedLanguage = 'en' | 'hi' | 'te' | 'ta' | 'ml' | 'kn';

export interface JwtPayload {
  sub: string;
  role: UserRole;
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function signSessionToken(payload: JwtPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: '7d' });
}

export function verifySessionToken(token: string): JwtPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded === 'object' && decoded !== null && typeof decoded.sub === 'string') {
      return decoded as JwtPayload;
    }
    return null;
  } catch {
    return null;
  }
}

function getAesKey(): Buffer {
  return crypto.createHash('sha256').update(env.OTP_ENCRYPTION_KEY).digest();
}

export function hmacOtp(otp: string): string {
  return crypto.createHmac('sha256', env.OTP_HMAC_SECRET).update(otp).digest('hex');
}

export function verifyOtpHmac(candidateOtp: string, storedHmac: string): boolean {
  const candidate = Buffer.from(hmacOtp(candidateOtp), 'hex');
  const expected = Buffer.from(storedHmac, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function encryptOtp(otp: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(otp, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptOtp(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split(':');
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Malformed encrypted OTP payload');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', getAesKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}
