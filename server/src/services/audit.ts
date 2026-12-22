import { pool } from '../db/pool.js';

export interface AuditEntry {
  actorUserId: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAudit(entry: AuditEntry): Promise<void> {
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      entry.actorUserId,
      entry.actorRole,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      JSON.stringify(entry.metadata ?? {})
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
  await pool.query(
    `INSERT INTO safety_events (user_id, event_type, details)
     VALUES ($1, $2, $3::jsonb)`,
    [userId, eventType, JSON.stringify(details)]
  );
}
