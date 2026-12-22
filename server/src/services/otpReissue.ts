import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { recordAudit } from './audit.js';
import { encryptOtp, hmacOtp } from './crypto.js';

export type OtpReissueResult =
  | {
      ok: true;
      order: {
        id: string;
        order_number: string;
        otp_attempts: number;
        otp_reissued_at: string;
        otp_reissue_reason: string;
      };
    }
  | { ok: false; status: number; error: string };

/**
 * Generates and stores a fresh 4-digit delivery OTP strictly after a 5-attempt lockout.
 * Plaintext OTP stays restricted to patient viewing via GET /api/orders/:id and is never logged.
 */
export async function reissueLockedOrderOtp(params: {
  orderId: string;
  actorUserId: string;
  actorRole: 'pharmacist' | 'admin';
  reason: string;
}): Promise<OtpReissueResult> {
  const trimmedReason = params.reason.trim();
  if (trimmedReason.length < 3 || trimmedReason.length > 300) {
    return {
      ok: false,
      status: 400,
      error: 'A clear reason (3-300 characters) is required to issue a new delivery OTP.'
    };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderRes = await client.query<{
      id: string;
      order_number: string;
      patient_user_id: string;
      status: string;
      is_rx_on_hold: boolean;
      otp_attempts: number;
      otp_verified_at: Date | null;
    }>(
      `SELECT id, order_number, patient_user_id, status, is_rx_on_hold, otp_attempts, otp_verified_at
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [params.orderId]
    );

    const order = orderRes.rows[0];
    if (!order) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Order not found' };
    }
    if (order.status === 'DELIVERED' || order.otp_verified_at !== null) {
      await client.query('ROLLBACK');
      return { ok: false, status: 409, error: 'Cannot issue OTP for an already delivered order' };
    }
    if (order.status === 'CANCELLED' || order.status === 'PHARMACIST_REJECTED') {
      await client.query('ROLLBACK');
      return { ok: false, status: 409, error: `Cannot issue OTP for order in status ${order.status}` };
    }
    if (order.is_rx_on_hold) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: 409,
        error: 'Cannot issue OTP while order is on hold for prescription review'
      };
    }
    if (order.otp_attempts < 5) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: 409,
        error: 'Replacement OTP can only be issued after OTP verification is locked (5 failed attempts).'
      };
    }

    const otpPlain = String(crypto.randomInt(1000, 10000));
    const otpHmacValue = hmacOtp(otpPlain);
    const otpEncryptedValue = encryptOtp(otpPlain);

    const updated = await client.query<{
      id: string;
      order_number: string;
      otp_attempts: number;
      otp_reissued_at: string;
      otp_reissue_reason: string;
    }>(
      `UPDATE orders
       SET
         otp_hmac = $1,
         otp_encrypted = $2,
         otp_attempts = 0,
         otp_reissued_at = NOW(),
         otp_reissued_by = $3,
         otp_reissue_reason = $4
       WHERE id = $5
       RETURNING id, order_number, otp_attempts, otp_reissued_at, otp_reissue_reason`,
      [otpHmacValue, otpEncryptedValue, params.actorUserId, trimmedReason, order.id]
    );

    await client.query(
      `INSERT INTO order_alerts (order_id, target_role, target_user_id, alert_type, title, message)
       VALUES ($1, 'patient', $2, 'OTP_REISSUED', $3, $4)`,
      [
        order.id,
        order.patient_user_id,
        'New delivery code issued',
        `A new 4-digit delivery code has been issued for Order #${order.order_number} after OTP lockout. Share the new code shown below with the rider once you receive the packet.`
      ]
    );

    await client.query('COMMIT');

    await recordAudit({
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: 'OTP_REISSUED_AFTER_LOCKOUT',
      entityType: 'order',
      entityId: order.id,
      metadata: {
        orderNumber: order.order_number,
        reason: trimmedReason,
        previousAttempts: order.otp_attempts
      }
    });

    return { ok: true, order: updated.rows[0] };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
