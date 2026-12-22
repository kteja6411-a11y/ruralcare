-- Allow multiple immutable prescription versions per consultation
ALTER TABLE prescriptions
  DROP CONSTRAINT IF EXISTS prescriptions_consultation_id_key;

ALTER TABLE prescriptions
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  ADD COLUMN IF NOT EXISTS supersedes_prescription_id UUID NULL REFERENCES prescriptions(id),
  ADD COLUMN IF NOT EXISTS correction_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS is_latest BOOLEAN NOT NULL DEFAULT TRUE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'prescriptions_consultation_version_unique'
  ) THEN
    ALTER TABLE prescriptions
      ADD CONSTRAINT prescriptions_consultation_version_unique UNIQUE (consultation_id, version);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_prescriptions_latest_per_consult
  ON prescriptions(consultation_id)
  WHERE is_latest = TRUE;

-- Database-level immutability guard for issued prescriptions and their items
CREATE OR REPLACE FUNCTION prevent_prescription_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Issued prescriptions cannot be deleted';
  END IF;

  IF OLD.consultation_id IS DISTINCT FROM NEW.consultation_id
     OR OLD.patient_user_id IS DISTINCT FROM NEW.patient_user_id
     OR OLD.family_member_id IS DISTINCT FROM NEW.family_member_id
     OR OLD.doctor_user_id IS DISTINCT FROM NEW.doctor_user_id
     OR OLD.doctor_reg_snapshot IS DISTINCT FROM NEW.doctor_reg_snapshot
     OR OLD.general_advice IS DISTINCT FROM NEW.general_advice
     OR OLD.version IS DISTINCT FROM NEW.version
     OR OLD.supersedes_prescription_id IS DISTINCT FROM NEW.supersedes_prescription_id
     OR OLD.correction_reason IS DISTINCT FROM NEW.correction_reason
     OR OLD.signed_at IS DISTINCT FROM NEW.signed_at THEN
    RAISE EXCEPTION 'Issued prescriptions are immutable; create a correction version instead';
  END IF;

  IF OLD.is_latest = FALSE AND NEW.is_latest = TRUE THEN
    RAISE EXCEPTION 'Superseded prescription cannot be restored as latest';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prescriptions_immutable ON prescriptions;
CREATE TRIGGER trg_prescriptions_immutable
  BEFORE UPDATE OR DELETE ON prescriptions
  FOR EACH ROW EXECUTE FUNCTION prevent_prescription_mutation();

CREATE OR REPLACE FUNCTION prevent_prescription_item_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Issued prescription items are immutable';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prescription_items_immutable ON prescription_items;
CREATE TRIGGER trg_prescription_items_immutable
  BEFORE UPDATE OR DELETE ON prescription_items
  FOR EACH ROW EXECUTE FUNCTION prevent_prescription_item_mutation();

-- Private prescription uploads owned by patients
CREATE TABLE IF NOT EXISTS uploaded_prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_filename TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'application/pdf')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  sha256 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_uploaded_prescriptions_patient ON uploaded_prescriptions(patient_user_id, created_at DESC);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS uploaded_rx_id UUID NULL REFERENCES uploaded_prescriptions(id);
