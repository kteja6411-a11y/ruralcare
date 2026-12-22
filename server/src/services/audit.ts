import { pool } from '../db/pool.js';

const SENSITIVE_KEY_PATTERN =
  /password|passwd|passphrase|secret|token|otp|delivery_code|deliverycode|hmac|encrypted|hash|authorization|cookie/i;

export function sanitizeForReadOnlyLog(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForReadOnlyLog(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeForReadOnlyLog(val);
      }
    }
    return out;
  }
  return value;
}

export interface AuditEntry {
  actorUserId: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAudit(entry: AuditEntry): Promise<void> {
  const safeMeta = sanitizeForReadOnlyLog(entry.metadata ?? {}) as Record<string, unknown>;
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      entry.actorUserId,
      entry.actorRole,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      JSON.stringify(safeMeta)
    ]
  );
}

export type SafetyEventType =
  | 'EMERGENCY_108_TRIGGERED'
  | 'SCHEDULE_X_BLOCKED'
  | 'UNVERIFIED_DOCTOR_BLOCKED'
  | 'INVALID_SUBSTITUTE_BLOCKED'
  | 'OTP_FAILED_ATTEMPT';

export async function recordSafetyEvent(
  userId: string | null,
  eventType: SafetyEventType,
  details: Record<string, unknown>
): Promise<void> {
  const safeDetails = sanitizeForReadOnlyLog(details) as Record<string, unknown>;
  await pool.query(
    `INSERT INTO safety_events (user_id, event_type, details)
     VALUES ($1, $2, $3::jsonb)`,
    [userId, eventType, JSON.stringify(safeDetails)]
  );
}
