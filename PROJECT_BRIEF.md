# RuralCare — Project Brief & Architecture Plan

> **Status:** Approved with updates — implementing Phase 1.  
> **Design Reference:** `RuralCare UI UX Concept.pdf` (4 screens in workspace root; official design reference).  
> **Core End-to-End Journey:** `book -> consult -> prescription -> pharmacist approval -> delivery confirmed by OTP`

---

## 1. Guiding Principles & Constraints

- **100% Free & Open-Source Tooling:** React + Vite + TypeScript, Tailwind CSS, Node.js + Express + TypeScript, PostgreSQL (`pg` + SQL migrations), WebRTC + `ws` (native WebSockets), `pdfkit` (server-side prescription PDFs), `tesseract.js` (client-side OCR), Web Speech API (`speechSynthesis` for Read Aloud), `bcryptjs`, `jsonwebtoken`, `zod`, Vitest/Supertest, Playwright. No paid APIs or paid third-party services.
- **Database Hosting (Docker Desktop):** Uses Docker Desktop with `postgres:16-alpine` via `docker-compose.yml` and standard `DATABASE_URL` configuration in `.env` (also compatible with any local PostgreSQL 16+ instance).
- **Payment Options:** Both Cash on Delivery (`COD`) and `Payment Test Mode` (`TEST_ONLINE`, clearly labeled simulated) are included in the order checkout flow.
- **All Fake Data Labeled `(Demo)`:** Every seeded doctor, patient, pharmacist, rider, clinic, registration number (`DEMO-...`), medicine catalog item, and simulated workflow (Test Payment Mode, Demo Call Simulator fallback, Call 108 / Call Rider web actions) is synthetic and clearly labeled `(Demo)` / `Simulated`.

---

## 2. Folder Structure

```text
RuralCare/
├── RuralCare UI UX Concept.pdf        # Existing 4-page visual reference
├── PROJECT_BRIEF.md                   # This plan (approval gate)
├── README.md                          # Setup commands, demo logins, deployment, 5-min demo script
├── docker-compose.yml                 # Free local PostgreSQL 16 container (postgres:16-alpine)
├── .env.example                       # Template for secrets & DB config (committed)
├── .gitignore                         # Ignores .env, node_modules, dist, uploads
├── package.json                       # Root workspace scripts (dev, build, test)
│
├── client/                            # React + Vite + TypeScript + Tailwind CSS
│   ├── index.html                     # Loads Noto Sans & Indic Noto fonts
│   ├── package.json
│   ├── tailwind.config.ts             # Design tokens (#0B6B5D, #F6FAF9, #10231F, #B3261E)
│   ├── vite.config.ts                 # Proxies /api and /ws to Express backend
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── index.css
│       ├── i18n/
│       │   ├── index.tsx              # Language context + localStorage & API persistence
│       │   └── locales/
│       │       ├── en.json            # English (default)
│       │       ├── hi.json            # हिन्दी (Hindi)
│       │       ├── te.json            # తెలుగు (Telugu)
│       │       ├── ta.json            # தமிழ் (Tamil)
│       │       ├── ml.json            # മലയാളം (Malayalam)
│       │       └── kn.json            # ಕನ್ನಡ (Kannada)
│       ├── api/                       # Typed fetch client & WebSocket helper
│       ├── auth/                      # Auth context, role guard, demo login helper
│       ├── components/
│       │   ├── layout/
│       │   │   ├── Header.tsx         # Home, Doctors, Medicines, My family, Language, Call 108
│       │   │   └── PageShell.tsx      # Centered spacious layout, mobile responsive
│       │   ├── common/                # LargeButton, StatusBadge, Emergency108Modal, ConsentBanner
│       │   └── call/                  # WebRTC Video/Audio call room + weak-internet audio toggle
│       ├── pages/
│       │   ├── HomePage.tsx           # Screen 1: "Hello · How can we help?"
│       │   ├── DoctorsPage.tsx        # Screen 2: "Choose a doctor" + audio/video choice
│       │   ├── PreConsultSafetyPage.tsx # Red-flag emergency screen + consent + booking
│       │   ├── ConsultationRoomPage.tsx # Live WebRTC video/audio consult + doctor Rx panel
│       │   ├── PrescriptionPage.tsx   # Screen 3: "Your prescription" + Read aloud + PDF + Order
│       │   ├── MedicinesPage.tsx      # Catalogue search, OTC/Rx badges, blocked Schedule X info
│       │   ├── CartCheckoutPage.tsx   # Cart, Rx upload/link, COD & Test Payment Mode
│       │   ├── OrderTrackingPage.tsx  # Screen 4: 4-step tracker + 4-digit Delivery code
│       │   ├── FamilyPage.tsx         # "My family" profiles & records
│       │   ├── ScanMedicinePage.tsx   # OCR label scanner + mandatory user confirmation
│       │   ├── LoginPage.tsx          # Email/Phone + password login & patient registration
│       │   ├── DoctorDashboardPage.tsx
│       │   ├── PharmacistDashboardPage.tsx
│       │   ├── RiderDashboardPage.tsx
│       │   └── AdminDashboardPage.tsx
│       └── utils/                     # Speech synthesis helper, formatting
│
├── server/                            # Node.js + Express + TypeScript
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts                   # HTTP + WebSocket bootstrap
│       ├── app.ts                     # Express middleware, helmet, cors, routes, error handler
│       ├── config/
│       │   └── env.ts                 # Validated env vars from .env
│       ├── db/
│       │   ├── pool.ts                # PostgreSQL connection pool (pg)
│       │   ├── migrate.ts             # Versioned SQL migration runner
│       │   ├── seed.ts                # Safe idempotent Demo seed data
│       │   └── migrations/
│       │       ├── 001_init.sql
│       │       └── 002_safety_and_audit.sql
│       ├── middleware/
│       │   ├── auth.ts                # JWT cookie verification & user hydration
│       │   ├── rbac.ts                # requireRole(...) & resource ownership checks
│       │   └── rateLimit.ts           # Auth & OTP brute-force protection
│       ├── services/
│       │   ├── crypto.ts              # Password hashing, OTP HMAC + AES-256-GCM encryption
│       │   ├── pdf.ts                 # Prescription PDF generator (pdfkit)
│       │   ├── safety.ts              # Schedule X blocker, emergency flag check, substitute matcher
│       │   ├── audit.ts               # Immutable audit logging
│       │   └── wsSignaling.ts         # WebRTC signaling & live room/order notifications
│       └── routes/
│           ├── auth.routes.ts
│           ├── family.routes.ts
│           ├── consents.routes.ts
│           ├── doctors.routes.ts
│           ├── consultations.routes.ts
│           ├── prescriptions.routes.ts
│           ├── medicines.routes.ts
│           ├── orders.routes.ts
│           ├── pharmacist.routes.ts
│           ├── rider.routes.ts
│           ├── ocr.routes.ts
│           └── admin.routes.ts
│
└── tests/                             # Integration & E2E acceptance test suite
    ├── api/                           # Vitest + Supertest (RBAC, safety, OTP, flow)
    └── e2e/                           # Playwright browser tests
```

---

## 3. PostgreSQL Database Schema

All primary keys use `UUID` (`gen_random_uuid()`), timestamps use `TIMESTAMPTZ`, and sensitive actions write to `audit_logs`.

### Core Tables

1. **`users`**
   - `id` UUID PK
   - `full_name` TEXT NOT NULL *(Demo suffix for seeded accounts)*
   - `phone` TEXT UNIQUE NOT NULL
   - `email` TEXT UNIQUE NULL
   - `password_hash` TEXT NOT NULL *(bcryptjs)*
   - `role` TEXT NOT NULL CHECK (`role IN ('patient','doctor','pharmacist','rider','admin')`)
   - `preferred_language` TEXT NOT NULL DEFAULT `'en'` CHECK (`preferred_language IN ('en','hi','te','ta','ml','kn')`)
   - `is_active` BOOLEAN NOT NULL DEFAULT TRUE
   - `is_demo` BOOLEAN NOT NULL DEFAULT TRUE
   - `created_at` TIMESTAMPTZ NOT NULL DEFAULT NOW()

2. **`doctor_profiles`**
   - `user_id` UUID PK REFERENCES `users(id)` ON DELETE CASCADE
   - `specialty` TEXT NOT NULL *(e.g. 'General physician', 'Child specialist')*
   - `languages` TEXT[] NOT NULL *(e.g. `{'te','en'}`)*
   - `registration_number` TEXT UNIQUE NOT NULL *(e.g. `'DEMO-TSMC-40219'`)*
   - `registration_council` TEXT NOT NULL *(e.g. `'Demo State Medical Council'`)*
   - `verification_status` TEXT NOT NULL DEFAULT `'PENDING'` CHECK (`verification_status IN ('PENDING','VERIFIED','SUSPENDED')`)
   - `verified_by` UUID NULL REFERENCES `users(id)`
   - `verified_at` TIMESTAMPTZ NULL
   - `consultation_fee_inr` INTEGER NOT NULL DEFAULT 0

3. **`family_members`**
   - `id` UUID PK
   - `account_user_id` UUID NOT NULL REFERENCES `users(id)` ON DELETE CASCADE
   - `full_name` TEXT NOT NULL
   - `relation` TEXT NOT NULL *(self, spouse, child, parent, other)*
   - `age_years` INTEGER NOT NULL CHECK (`age_years >= 0 AND age_years <= 120`)
   - `sex` TEXT NOT NULL CHECK (`sex IN ('female','male','other')`)
   - `preferred_language` TEXT NOT NULL DEFAULT `'en'`
   - `allergies_notes` TEXT NULL
   - `created_at` TIMESTAMPTZ NOT NULL DEFAULT NOW()

4. **`consent_records`**
   - `id` UUID PK
   - `user_id` UUID NOT NULL REFERENCES `users(id)` ON DELETE CASCADE
   - `consent_type` TEXT NOT NULL CHECK (`consent_type IN ('TELEMEDICINE_CONSULT','PRESCRIPTION_ORDER','OCR_SCAN','DATA_PRIVACY')`)
   - `consent_version` TEXT NOT NULL *(e.g. `'v1.0'`)*
   - `language` TEXT NOT NULL
   - `accepted` BOOLEAN NOT NULL
   - `ip_address` TEXT NULL
   - `accepted_at` TIMESTAMPTZ NOT NULL DEFAULT NOW()

5. **`consultations`**
   - `id` UUID PK
   - `patient_user_id` UUID NOT NULL REFERENCES `users(id)`
   - `family_member_id` UUID NOT NULL REFERENCES `family_members(id)`
   - `doctor_user_id` UUID NOT NULL REFERENCES `users(id)`
   - `consent_id` UUID NOT NULL REFERENCES `consent_records(id)`
   - `call_mode` TEXT NOT NULL CHECK (`call_mode IN ('VIDEO','AUDIO_ONLY')`)
   - `scheduled_for` TIMESTAMPTZ NOT NULL
   - `intake_note` TEXT NULL *(brief non-diagnostic visit reason)*
   - `emergency_screen_passed` BOOLEAN NOT NULL *(must be TRUE to exist in active booking; emergency flags abort before booking & log to `safety_events`)*
   - `status` TEXT NOT NULL DEFAULT `'BOOKED'` CHECK (`status IN ('BOOKED','IN_PROGRESS','COMPLETED','CANCELLED')`)
   - `room_code` TEXT UNIQUE NOT NULL
   - `started_at` TIMESTAMPTZ NULL
   - `ended_at` TIMESTAMPTZ NULL
   - `created_at` TIMESTAMPTZ NOT NULL DEFAULT NOW()

6. **`medicines`**
   - `id` UUID PK
   - `brand_name` TEXT NOT NULL *(labeled `(Demo)`) *
   - `salt_composition` TEXT NOT NULL *(e.g. `'Paracetamol'`, `'Amoxicillin'`, `'Metformin'`)*
   - `strength` TEXT NOT NULL *(e.g. `'500 mg'`, `'250 mg/5 ml'`)*
   - `dosage_form` TEXT NOT NULL *(e.g. `'tablet'`, `'syrup'`, `'capsule'`, `'inhaler'`)*
   - `is_generic` BOOLEAN NOT NULL DEFAULT FALSE
   - `requires_prescription` BOOLEAN NOT NULL DEFAULT TRUE
   - `schedule_class` TEXT NOT NULL CHECK (`schedule_class IN ('OTC','H','H1','X','NARCOTIC','PSYCHOTROPIC')`)
   - `is_blocked_controlled` BOOLEAN GENERATED ALWAYS AS (`schedule_class IN ('X','NARCOTIC','PSYCHOTROPIC')`) STORED
   - `price_inr` NUMERIC(10,2) NOT NULL CHECK (`price_inr >= 0`)
   - `stock_qty` INTEGER NOT NULL DEFAULT 0 CHECK (`stock_qty >= 0`)
   - `is_active` BOOLEAN NOT NULL DEFAULT TRUE
   - `created_at` TIMESTAMPTZ NOT NULL DEFAULT NOW()
   - *Index on `(salt_composition, strength, dosage_form)` to power exact-match generic substitute lookups.*

7. **`prescriptions`**
   - `id` UUID PK
   - `consultation_id` UUID UNIQUE NOT NULL REFERENCES `consultations(id)`
   - `patient_user_id` UUID NOT NULL REFERENCES `users(id)`
   - `family_member_id` UUID NOT NULL REFERENCES `family_members(id)`
   - `doctor_user_id` UUID NOT NULL REFERENCES `users(id)`
   - `doctor_reg_snapshot` TEXT NOT NULL *(immutable snapshot of verified registration number at signing)*
   - `general_advice` TEXT NULL *(follow-up & lifestyle guidance; no automated diagnosis)*
   - `signed_at` TIMESTAMPTZ NOT NULL DEFAULT NOW()

8. **`prescription_items`**
   - `id` UUID PK
   - `prescription_id` UUID NOT NULL REFERENCES `prescriptions(id)` ON DELETE CASCADE
   - `medicine_id` UUID NOT NULL REFERENCES `medicines(id)`
   - `medicine_name_snapshot` TEXT NOT NULL
   - `salt_snapshot` TEXT NOT NULL
   - `strength_snapshot` TEXT NOT NULL
   - `dosage_form_snapshot` TEXT NOT NULL
   - `schedule_pattern` TEXT NOT NULL *(e.g. `'Morning and night'`)*
   - `food_instruction` TEXT NOT NULL *(e.g. `'after food'`, `'before food'`, `'anytime'`)*
   - `duration_days` INTEGER NOT NULL CHECK (`duration_days > 0 AND duration_days <= 180`)
   - `quantity` INTEGER NOT NULL CHECK (`quantity > 0`)
   - `notes` TEXT NULL

9. **`orders`**
   - `id` UUID PK
   - `order_number` TEXT UNIQUE NOT NULL *(e.g. `'RC-2026-0001'`)*
   - `patient_user_id` UUID NOT NULL REFERENCES `users(id)`
   - `family_member_id` UUID NULL REFERENCES `family_members(id)`
   - `prescription_id` UUID NULL REFERENCES `prescriptions(id)`
   - `uploaded_rx_path` TEXT NULL *(when patient uploads an external Rx image)*
   - `consent_id` UUID NOT NULL REFERENCES `consent_records(id)`
   - `requires_pharmacist_approval` BOOLEAN NOT NULL DEFAULT TRUE
   - `status` TEXT NOT NULL DEFAULT `'ORDER_PLACED'` CHECK (`status IN ('ORDER_PLACED','PHARMACIST_APPROVED','PHARMACIST_REJECTED','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')`)
   - `payment_method` TEXT NOT NULL CHECK (`payment_method IN ('COD','TEST_ONLINE')`)
   - `payment_status` TEXT NOT NULL DEFAULT `'PENDING'` CHECK (`payment_status IN ('PENDING','SIMULATED_PAID','COD_COLLECTED')`)
   - `total_inr` NUMERIC(10,2) NOT NULL
   - `delivery_address` TEXT NOT NULL
   - `delivery_phone` TEXT NOT NULL
   - `pharmacist_user_id` UUID NULL REFERENCES `users(id)`
   - `pharmacist_note` TEXT NULL
   - `pharmacist_decided_at` TIMESTAMPTZ NULL
   - `rider_user_id` UUID NULL REFERENCES `users(id)`
   - `dispatched_at` TIMESTAMPTZ NULL
   - `delivered_at` TIMESTAMPTZ NULL
   - `otp_hmac` TEXT NOT NULL *(HMAC-SHA256 of 4-digit OTP)*
   - `otp_encrypted` TEXT NOT NULL *(AES-256-GCM ciphertext; decrypted ONLY for owning patient)*
   - `otp_attempts` INTEGER NOT NULL DEFAULT 0
   - `otp_verified_at` TIMESTAMPTZ NULL
   - `created_at` TIMESTAMPTZ NOT NULL DEFAULT NOW()

10. **`order_items`**
    - `id` UUID PK
    - `order_id` UUID NOT NULL REFERENCES `orders(id)` ON DELETE CASCADE
    - `medicine_id` UUID NOT NULL REFERENCES `medicines(id)`
    - `quantity` INTEGER NOT NULL CHECK (`quantity > 0`)
    - `unit_price_inr` NUMERIC(10,2) NOT NULL
    - `requires_prescription` BOOLEAN NOT NULL
    - `substituted_medicine_id` UUID NULL REFERENCES `medicines(id)`
    - `substitution_confirmed_by` UUID NULL REFERENCES `users(id)`
    - `substitution_confirmed_at` TIMESTAMPTZ NULL
    - `substitution_reason` TEXT NULL

11. **`ocr_scans`**
    - `id` UUID PK
    - `user_id` UUID NOT NULL REFERENCES `users(id)`
    - `raw_text` TEXT NOT NULL
    - `confirmed_text` TEXT NOT NULL
    - `user_confirmed` BOOLEAN NOT NULL CHECK (`user_confirmed = TRUE`) *(DB rejects unconfirmed OCR writes)*
    - `matched_medicine_id` UUID NULL REFERENCES `medicines(id)`
    - `confirmed_at` TIMESTAMPTZ NOT NULL DEFAULT NOW()

12. **`audit_logs`** & **`safety_events`**
    - `audit_logs`: `id`, `actor_user_id`, `actor_role`, `action`, `entity_type`, `entity_id`, `metadata` JSONB, `created_at`.
    - `safety_events`: `id`, `user_id` NULL, `event_type` (`EMERGENCY_108_TRIGGERED`, `SCHEDULE_X_BLOCKED`, `UNVERIFIED_DOCTOR_BLOCKED`, `INVALID_SUBSTITUTE_BLOCKED`, `OTP_FAILED_ATTEMPT`), `details` JSONB, `created_at`.

---

## 4. Roles & Server-Side Permissions

Every API endpoint enforces JWT session verification + role checks + resource ownership on the server.

| Capability | Patient | Doctor | Pharmacist | Rider | Admin |
|---|:---:|:---:|:---:|:---:|:---:|
| Register / Login / Switch Language | Yes | Yes | Yes | Yes | Yes |
| Record Consent & Manage `My family` | Own only | Own profile | Own profile | Own profile | View audit |
| Search Verified Doctors & Book Call | Yes (after 108 screen) | View queue | No | No | View all |
| Join Video / Audio Consult | Own consults | Assigned consults | No | No | No |
| Write & Sign Prescriptions | No | **VERIFIED only** | No | No | No |
| View / Download Prescription PDF | Own only | Issued by self | Linked to order | No | Audit view |
| Browse Safe Catalogue & Place Orders | Yes | No | No | No | Manage catalogue |
| Dispense / Block Schedule X / Narcotics / Psychotropics | Blocked | Blocked | Blocked | Blocked | Blocked (Dispense disabled) |
| Approve / Reject Rx Orders & Confirm Generic Substitutes | No | No | Yes (exact salt+strength+form) | No | Audit view |
| View `PHARMACIST_APPROVED` Orders & Mark Out for Delivery | Own order | No | Yes | Assigned/Available | View all |
| View Plaintext 4-Digit Delivery OTP | **Own order ONLY** | No | No | **NEVER** | **NEVER** |
| Submit OTP to Confirm Delivery | No | No | No | Yes (rate-limited) | No |
| OCR Label Scan + Confirm Before Use | Yes | No | No | No | View logs |
| Verify Doctors / Manage Staff & Catalogue / Audit Logs | No | No | No | No | Yes |

---

## 5. REST API & WebSocket Endpoints

### Auth, Consents & Profile
- `POST /api/auth/register` — Register patient account (hashed password, sets `httpOnly` cookie)
- `POST /api/auth/login` — Authenticate any role (verifies password hash)
- `POST /api/auth/logout` — Clear auth cookie
- `GET /api/auth/me` — Current authenticated user + role profile
- `PATCH /api/auth/language` — Persist user's selected language (`en|hi|te|ta|ml|kn`)
- `POST /api/consents` — Store explicit user consent record (`TELEMEDICINE_CONSULT`, `PRESCRIPTION_ORDER`, `OCR_SCAN`, `DATA_PRIVACY`)
- `GET /api/consents` — User's consent history

### Family Profiles (`patient`)
- `GET /api/family` — List patient's family profiles
- `POST /api/family` — Add family member
- `PATCH /api/family/:id` — Update own family member
- `DELETE /api/family/:id` — Remove non-self family member

### Doctors & Consultations (`patient`, `doctor`)
- `GET /api/doctors` — List verified doctors (`verification_status = 'VERIFIED'`), filter by specialty/language
- `POST /api/safety/emergency-check` — Server records safety screening (`EMERGENCY_108_TRIGGERED` if red flags true, returning hard-stop 108 instruction; no diagnosis/medicines)
- `POST /api/consultations` — Book Video or Audio-only call (requires valid consent + passed emergency screen + verified doctor)
- `GET /api/consultations` — List own consultations (`patient`) or assigned queue (`doctor`)
- `GET /api/consultations/:id` — Consultation detail (ownership checked)
- `PATCH /api/consultations/:id/status` — Start / complete / switch `VIDEO <-> AUDIO_ONLY`
- `WS /ws?token=...` — WebRTC signaling (`offer`, `answer`, `ice-candidate`, `audio-only-switch`, `call-ended`) & live status updates

### Prescriptions (`doctor`, `patient`, `pharmacist`)
- `POST /api/prescriptions` — Create & sign prescription (`doctor` with `VERIFIED` status only; blocks Schedule X/narcotic/psychotropic items)
- `GET /api/prescriptions` — Patient's own prescriptions or Doctor's issued prescriptions
- `GET /api/prescriptions/:id` — Single prescription with doctor registration snapshot
- `GET /api/prescriptions/:id/pdf` — Stream generated PDF prescription (with Demo label & verified registration number)

### Medicines, Cart & Orders (`patient`, `pharmacist`, `rider`)
- `GET /api/medicines` — Search active safe medicines; controlled items (`X`, `NARCOTIC`, `PSYCHOTROPIC`) flagged & non-orderable
- `POST /api/orders` — Place order from prescription or catalogue (`multipart` optional Rx upload; blocks controlled items; sets `ORDER_PLACED`; generates encrypted + HMAC 4-digit OTP)
- `GET /api/orders` — Patient's own orders (decrypts `delivery_code` ONLY for owning patient)
- `GET /api/orders/:id` — Single order detail + tracker steps + `delivery_code` (patient owner only)
- `POST /api/orders/:id/pay-test` — Simulated payment confirmation for `TEST_ONLINE` orders

### Pharmacist Queue (`pharmacist`)
- `GET /api/pharmacist/orders` — List orders awaiting pharmacist check (`ORDER_PLACED`) and recent decisions
- `GET /api/pharmacist/orders/:id/substitutes` — Find exact-match generic substitutes (`same salt_composition, strength, dosage_form`, active & not controlled)
- `POST /api/pharmacist/orders/:id/substitute` — Propose & confirm generic substitute (`pharmacist_confirmed = true`, validated server-side)
- `POST /api/pharmacist/orders/:id/decision` — Approve (`PHARMACIST_APPROVED`) or reject (`PHARMACIST_REJECTED` with reason); re-validates Rx presence & zero controlled drugs

### Rider Dashboard (`rider`)
- `GET /api/rider/orders` — List `PHARMACIST_APPROVED` & own `OUT_FOR_DELIVERY` / `DELIVERED` orders (**OTP fields stripped**)
- `POST /api/rider/orders/:id/dispatch` — Claim & mark `OUT_FOR_DELIVERY`
- `POST /api/rider/orders/:id/confirm-delivery` — Verify 4-digit OTP against `otp_hmac` (max 5 failed attempts), mark `DELIVERED` & `COD_COLLECTED` if COD

### OCR Scanner (`patient`)
- `POST /api/ocr/confirm` — Save & match user-confirmed OCR medicine label text (requires `user_confirmed === true`, matches against safe catalogue)

### Admin (`admin`)
- `GET /api/admin/users` — List users & verification statuses
- `PATCH /api/admin/doctors/:userId/verify` — Verify or suspend doctor + validate registration number
- `POST /api/admin/medicines` & `PATCH /api/admin/medicines/:id` — Manage medicine catalogue
- `GET /api/admin/audit-logs` — View compliance `audit_logs` & `safety_events`

---

## 6. UI/UX & Localization Specifications

- **Palette & Fonts (`RuralCare UI UX Concept.pdf`):**
  - Primary Teal: `#0B6B5D` (wordmark, primary CTA buttons, numbered active stepper circles)
  - Soft Teal Surface: `#EAF3F1` (`Weak internet?` card, `Delivery code` card)
  - Pharmacist Amber Surface: `#FDF0D5` with border `#E5C98B` (`Pharmacist check needed`)
  - Background: `#F6FAF9` | Card: `#FFFFFF` | Text: `#10231F` | Muted Text: `#4B635E`
  - Emergency Red: `#B3261E` — strictly reserved for `Call 108` and emergency red-flag stop screens.
  - Font: `Noto Sans` (with Devanagari, Telugu, Tamil, Malayalam, Kannada coverage).
- **Persistent Header:**
  - `RuralCare` | `Home` `Doctors` `Medicines` `My family` | `Language` dropdown (`English`, `हिन्दी`, `తెలుగు`, `தமிழ்`, `മലയാളം`, `ಕನ್ನಡ`) | Red `Call 108` button.
  - Contextual account/role switch pill cleanly placed on secondary bar or inside account menu so the main header stays faithful to the 4 reference screens.
- **Screen Principles:**
  - One primary task per screen, large 48px+ tap targets, clear spacing, responsive grid/stack for laptop and phone.
  - Dedicated screens matching the 4 reference pages:
    1. Home (`Hello · How can we help?`)
    2. Choose a doctor (`Dr. A (Demo)`, `Weak internet? Choose an audio-only call.`, `Video call` / `Audio call`)
    3. Your prescription (`[MEDICINE] [STRENGTH]`, `Pharmacist check needed`, `Order these medicines`, `Read aloud`, `Download PDF`)
    4. Your order is on the way (4-step timeline `1..4`, `Delivery code` `4 8 2 1`, `Call rider`, `Get help`)
- **Translation Files:**
  - All UI copy externalized to `client/src/i18n/locales/{en,hi,te,ta,ml,kn}.json` (including labels, safety prompts, error messages, role workspace copy, and status steps). Selection saved to `localStorage` and user DB record.

---

## 7. Phased Implementation Plan

After each phase, I will start the PostgreSQL database, backend, and frontend, test the running application in a live browser across laptop & mobile viewports, capture/present verification evidence, and explicitly list what remains incomplete.

- **Phase 1 — Foundation, Database, Auth/RBAC, 6-Language UI, Family Profiles & Admin Doctor Verification**
  - Setup workspace (`client/`, `server/`, `docker-compose.yml` with `postgres:16-alpine`, `.env.example`, `.gitignore`).
  - Implement PostgreSQL schema migrations & idempotent `(Demo)` seed data (all 5 roles + verified & pending doctors + medicine formulary including OTC, Rx, and blocked Schedule X/narcotic/psychotropic entries).
  - Implement Auth (`bcryptjs` + JWT `httpOnly` cookies), RBAC middleware, Consent API, Family API, Admin Doctor Verification API (`GET /api/admin/users`, `PATCH /api/admin/doctors/:userId/verify`), and Audit logging.
  - Build Design System & Shell matching `RuralCare UI UX Concept.pdf`, all 6 translation JSON files (`en`, `hi`, `te`, `ta`, `ml`, `kn`) with persistence, `Call 108` modal, Home page, Login/Register & Demo role sign-in, `My family` CRUD page, and Admin Doctor Verification UI (`/admin`).
- **Phase 2 — Doctor Search, Emergency Red-Flag Gate, Booking & Video/Audio Call**
  - Build `Choose a doctor` screen (`DoctorsPage`) with verified doctor filtering (`verification_status = 'VERIFIED'` only), language tags, reg numbers, and `Weak internet?` audio-only option.
  - Build pre-consult emergency symptom stop screen (`Call 108` hard stop on red flags; zero diagnosis/medicine suggestions) + explicit telemedicine consent check.
  - Build Consultation Booking API, Doctor Queue dashboard, and WebRTC signaling over `ws` with Video / Audio-only toggle (plus clearly labeled `Simulated (Demo)` call test mode when no camera/mic or single-browser testing).
- **Phase 3 — Verified Prescriptions, PDF, Read Aloud & Medicine Catalogue / Cart (COD & Payment Test Mode)**
  - Build Doctor prescription composer with strict server-side `VERIFIED` doctor check & Schedule X/narcotic/psychotropic blocker.
  - Build `Your prescription` screen matching Page 3 (`Pharmacist check needed` amber card, `Read aloud` via Web Speech API, `Download PDF` via `pdfkit`, `Order these medicines` CTA).
  - Build Medicine Catalogue, Cart & Checkout confirming both `COD` and `Payment Test Mode (Simulated)` payment options, external prescription image upload, and order creation with encrypted + HMAC 4-digit OTP.
- **Phase 4 — Pharmacist Approval, Generic Substitutes, Rider Dashboard & OTP Delivery**
  - Build Pharmacist dashboard: review prescription & uploaded Rx, approve/reject orders, propose & confirm exact-match generic substitutes (`same salt + strength + form`, `pharmacist_confirmed = true`).
  - Build Rider dashboard: view `PHARMACIST_APPROVED` orders (OTP hidden from rider API), mark `OUT_FOR_DELIVERY`, confirm delivery by entering patient's 4-digit OTP (with attempt lockout & COD collection status).
  - Build `Your order is on the way` tracking screen matching Page 4 (`1..4` steps, `Delivery code` card, `Call rider` (Simulated Demo), `Get help`).
- **Phase 5 — Medicine Label OCR Scanner & Full Admin Console**
  - Build `Scan a medicine` (`tesseract.js` client-side OCR + demo medicine label presets) with mandatory user review/edit/confirmation gate before catalogue lookup & storage.
  - Expand Admin console (`/admin`) with full medicine catalogue management (Schedule class controls), pharmacist/rider management, and `audit_logs` & `safety_events` viewer.
- **Phase 6 — End-to-End Tests, Security & Accessibility Audit, Documentation & Demo Script**
  - Complete automated API integration & Playwright end-to-end test suite across all 5 roles, 6 languages, and mobile/laptop viewports.
  - Run security hardening & accessibility checks (WCAG AA contrast, keyboard navigation, ARIA labels, RBAC/IDOR checks, rate-limiting verification).
  - Write comprehensive `README.md` with setup commands, Docker PostgreSQL commands, deployment steps, demo logins for every role (`patient`, `doctor`, `pharmacist`, `rider`, `admin`), and a 5-minute guided demo script.

---

## 8. Acceptance Tests

1. **Core End-to-End Journey (Happy Path):**
   - *Given* a logged-in patient with a family profile and accepted consent, *when* they pass the emergency screen, book an audio or video consult with a verified `(Demo)` doctor, complete the call, receive a signed prescription, click `Order these medicines`, checkout via COD or Payment Test Mode, have a pharmacist approve the order, and have a rider mark it out for delivery and enter the patient's 4-digit `Delivery code`, *then* the order reaches `DELIVERED` and all 4 tracker steps are complete.
2. **Design & Navigation Fidelity:**
   - Visual inspection confirms `#0B6B5D` teal, `#F6FAF9` background, `#10231F` text, `Noto Sans`, `#B3261E` reserved solely for `Call 108` / emergency screens, persistent header items (`Home`, `Doctors`, `Medicines`, `My family`, `Language`, `Call 108`), and matching layouts across laptop (`1280x800`) and mobile (`390x844`).
3. **6-Language Persistence:**
   - Switching Language dropdown to Hindi, Telugu, Tamil, Malayalam, or Kannada translates all visible UI labels immediately and persists across page reload.
4. **Emergency Red-Flag Hard Stop & No-Diagnosis Rule:**
   - Selecting any emergency symptom during pre-consult screening aborts booking immediately, displays `#B3261E` `Call 108`, logs `EMERGENCY_108_TRIGGERED`, and never shows any diagnosis or medicine recommendation.
5. **Verified Doctor & Controlled Drug Blocks:**
   - An unverified/pending doctor receives HTTP `403` when attempting to create a prescription.
   - Any attempt (via UI or direct API) to prescribe, add to cart, order, or approve a Schedule X, narcotic, or psychotropic medicine returns HTTP `403`/`422` and logs `SCHEDULE_X_BLOCKED`.
6. **Prescription Gate & Exact-Match Generic Substitutes:**
   - An order containing Rx medicines cannot move to `OUT_FOR_DELIVERY` until a pharmacist sets `PHARMACIST_APPROVED`.
   - Proposing a generic substitute with a different salt, strength, or dosage form fails server validation (`422`); an exact match requires explicit pharmacist confirmation before applying.
7. **OCR Confirmation Gate:**
   - Scanning a medicine label requires explicit user review and confirmation checkbox/action before matching or saving; `POST /api/ocr/confirm` with `user_confirmed: false` returns `400`.
8. **Server-Side RBAC & OTP Privacy:**
   - Patient A cannot read Patient B's family, prescriptions, orders, or OTP (`403`).
   - Rider API responses never contain the plaintext `delivery_code`.
   - Submitting wrong OTP fails delivery (`400`), increments `otp_attempts`, and locks after 5 attempts; submitting the matching 4-digit OTP completes delivery.
9. **Prescription PDF & Read Aloud:**
   - Downloading a prescription produces a valid non-empty PDF containing the patient/family name, medicine details, `(Demo)` doctor name, and verified registration number; clicking `Read aloud` triggers speech synthesis.
