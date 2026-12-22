CREATE TABLE IF NOT EXISTS emergency_screenings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  red_flags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  passed BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  consumed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_emergency_screenings_user ON emergency_screenings(user_id, created_at DESC);

ALTER TABLE consultations
  ADD COLUMN IF NOT EXISTS emergency_screening_id UUID NULL REFERENCES emergency_screenings(id);
