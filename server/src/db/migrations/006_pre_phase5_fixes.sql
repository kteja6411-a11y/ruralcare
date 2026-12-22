-- Pre-Phase 5 Safety & Fulfillment Fixes:
-- 1. OTP lockout recovery (pharmacist/admin reissue with logged reason)
-- 2. Patient held-order cancellation
-- 3. Post-dispatch prescription correction hold & persistent role alerts

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS otp_reissued_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS otp_reissued_by UUID NULL REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS otp_reissue_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS post_dispatch_hold BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS rx_hold_reviewed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS rx_hold_reviewed_by UUID NULL REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS rx_hold_review_note TEXT NULL;

CREATE TABLE IF NOT EXISTS order_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  target_role TEXT NOT NULL CHECK (target_role IN ('patient', 'pharmacist', 'rider', 'admin')),
  target_user_id UUID NULL REFERENCES users(id) ON DELETE CASCADE,
  alert_type TEXT NOT NULL CHECK (
    alert_type IN (
      'POST_DISPATCH_RX_CORRECTED',
      'POST_DISPATCH_CLEARED',
      'POST_DISPATCH_RECALLED',
      'OTP_REISSUED'
    )
  ),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged_by UUID NULL REFERENCES users(id),
  acknowledged_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_alerts_role_ack
  ON order_alerts(target_role, is_acknowledged, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_alerts_order
  ON order_alerts(order_id, created_at DESC);
