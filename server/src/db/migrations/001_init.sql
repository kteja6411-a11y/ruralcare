CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('patient', 'doctor', 'pharmacist', 'rider', 'admin')),
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'hi', 'te', 'ta', 'ml', 'kn')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS doctor_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  specialty TEXT NOT NULL,
  languages TEXT[] NOT NULL DEFAULT ARRAY['en'],
  registration_number TEXT UNIQUE NOT NULL,
  registration_council TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN ('PENDING', 'VERIFIED', 'SUSPENDED')),
  verified_by UUID NULL REFERENCES users(id),
  verified_at TIMESTAMPTZ NULL,
  consultation_fee_inr INTEGER NOT NULL DEFAULT 0 CHECK (consultation_fee_inr >= 0)
);

CREATE TABLE IF NOT EXISTS family_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  relation TEXT NOT NULL CHECK (relation IN ('self', 'spouse', 'child', 'parent', 'other')),
  age_years INTEGER NOT NULL CHECK (age_years >= 0 AND age_years <= 120),
  sex TEXT NOT NULL CHECK (sex IN ('female', 'male', 'other')),
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'hi', 'te', 'ta', 'ml', 'kn')),
  allergies_notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_family_members_account ON family_members(account_user_id);

CREATE TABLE IF NOT EXISTS consent_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_type TEXT NOT NULL CHECK (consent_type IN ('TELEMEDICINE_CONSULT', 'PRESCRIPTION_ORDER', 'OCR_SCAN', 'DATA_PRIVACY')),
  consent_version TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('en', 'hi', 'te', 'ta', 'ml', 'kn')),
  accepted BOOLEAN NOT NULL,
  ip_address TEXT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consent_records_user ON consent_records(user_id, consent_type, accepted_at DESC);

CREATE TABLE IF NOT EXISTS consultations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_user_id UUID NOT NULL REFERENCES users(id),
  family_member_id UUID NOT NULL REFERENCES family_members(id),
  doctor_user_id UUID NOT NULL REFERENCES users(id),
  consent_id UUID NOT NULL REFERENCES consent_records(id),
  call_mode TEXT NOT NULL CHECK (call_mode IN ('VIDEO', 'AUDIO_ONLY')),
  scheduled_for TIMESTAMPTZ NOT NULL,
  intake_note TEXT NULL,
  emergency_screen_passed BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'BOOKED' CHECK (status IN ('BOOKED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  room_code TEXT UNIQUE NOT NULL,
  started_at TIMESTAMPTZ NULL,
  ended_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS medicines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_name TEXT NOT NULL,
  salt_composition TEXT NOT NULL,
  strength TEXT NOT NULL,
  dosage_form TEXT NOT NULL,
  is_generic BOOLEAN NOT NULL DEFAULT FALSE,
  requires_prescription BOOLEAN NOT NULL DEFAULT TRUE,
  schedule_class TEXT NOT NULL CHECK (schedule_class IN ('OTC', 'H', 'H1', 'X', 'NARCOTIC', 'PSYCHOTROPIC')),
  is_blocked_controlled BOOLEAN GENERATED ALWAYS AS (schedule_class IN ('X', 'NARCOTIC', 'PSYCHOTROPIC')) STORED,
  price_inr NUMERIC(10, 2) NOT NULL CHECK (price_inr >= 0),
  stock_qty INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_medicines_substitute ON medicines(salt_composition, strength, dosage_form);

CREATE TABLE IF NOT EXISTS prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_id UUID UNIQUE NOT NULL REFERENCES consultations(id),
  patient_user_id UUID NOT NULL REFERENCES users(id),
  family_member_id UUID NOT NULL REFERENCES family_members(id),
  doctor_user_id UUID NOT NULL REFERENCES users(id),
  doctor_reg_snapshot TEXT NOT NULL,
  general_advice TEXT NULL,
  signed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prescription_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  medicine_id UUID NOT NULL REFERENCES medicines(id),
  medicine_name_snapshot TEXT NOT NULL,
  salt_snapshot TEXT NOT NULL,
  strength_snapshot TEXT NOT NULL,
  dosage_form_snapshot TEXT NOT NULL,
  schedule_pattern TEXT NOT NULL,
  food_instruction TEXT NOT NULL,
  duration_days INTEGER NOT NULL CHECK (duration_days > 0 AND duration_days <= 180),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  notes TEXT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT UNIQUE NOT NULL,
  patient_user_id UUID NOT NULL REFERENCES users(id),
  family_member_id UUID NULL REFERENCES family_members(id),
  prescription_id UUID NULL REFERENCES prescriptions(id),
  uploaded_rx_path TEXT NULL,
  consent_id UUID NOT NULL REFERENCES consent_records(id),
  requires_pharmacist_approval BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'ORDER_PLACED' CHECK (
    status IN ('ORDER_PLACED', 'PHARMACIST_APPROVED', 'PHARMACIST_REJECTED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
  ),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('COD', 'TEST_ONLINE')),
  payment_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN ('PENDING', 'SIMULATED_PAID', 'COD_COLLECTED')),
  total_inr NUMERIC(10, 2) NOT NULL CHECK (total_inr >= 0),
  delivery_address TEXT NOT NULL,
  delivery_phone TEXT NOT NULL,
  pharmacist_user_id UUID NULL REFERENCES users(id),
  pharmacist_note TEXT NULL,
  pharmacist_decided_at TIMESTAMPTZ NULL,
  rider_user_id UUID NULL REFERENCES users(id),
  dispatched_at TIMESTAMPTZ NULL,
  delivered_at TIMESTAMPTZ NULL,
  otp_hmac TEXT NOT NULL,
  otp_encrypted TEXT NOT NULL,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  otp_verified_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  medicine_id UUID NOT NULL REFERENCES medicines(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_inr NUMERIC(10, 2) NOT NULL CHECK (unit_price_inr >= 0),
  requires_prescription BOOLEAN NOT NULL,
  substituted_medicine_id UUID NULL REFERENCES medicines(id),
  substitution_confirmed_by UUID NULL REFERENCES users(id),
  substitution_confirmed_at TIMESTAMPTZ NULL,
  substitution_reason TEXT NULL
);

CREATE TABLE IF NOT EXISTS ocr_scans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  raw_text TEXT NOT NULL,
  confirmed_text TEXT NOT NULL,
  user_confirmed BOOLEAN NOT NULL CHECK (user_confirmed = TRUE),
  matched_medicine_id UUID NULL REFERENCES medicines(id),
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
