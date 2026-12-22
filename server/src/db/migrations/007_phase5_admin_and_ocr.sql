-- Phase 5: Medicine Label OCR Scanner & Full Admin Console + Read-Only Audit/Safety Enforcement

ALTER TABLE ocr_scans
  ADD COLUMN IF NOT EXISTS confidence_score NUMERIC(5, 2) NULL,
  ADD COLUMN IF NOT EXISTS low_confidence BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'UPLOAD'
    CHECK (source_type IN ('UPLOAD', 'CAMERA', 'DEMO_PRESET'));

CREATE OR REPLACE FUNCTION prevent_audit_or_safety_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs and safety events are strictly read-only and immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_or_safety_mutation();

DROP TRIGGER IF EXISTS trg_safety_events_immutable ON safety_events;
CREATE TRIGGER trg_safety_events_immutable
  BEFORE UPDATE OR DELETE ON safety_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_or_safety_mutation();
