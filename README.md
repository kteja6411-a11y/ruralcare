# RuralCare (Demo)

Simple, accessible, free-and-open-source telemedicine and medicine delivery web application designed for rural India.

## Live Demo

- **URL:** https://ruralcare-demo.onrender.com
- Uses **fake data only** (`Demo Mode — Fake data only`; synthetic accounts, doctors, medicines, and simulated flows).
- Hosted on Render Free Tier and **takes up to a minute to wake** after inactivity.
- Video/audio calls use STUN with **no TURN relay** (plus a clearly labeled simulated demo fallback).
- The Free PostgreSQL **database expires on January 21, 2027**.

> **Important Demo Disclaimer:** Every account, doctor, registration number (`DEMO-...`), medicine, order, and payment shown in this app is synthetic **(Demo)** data. Simulated capabilities (**Payment Test Mode**, **Simulated Demo Call stream**, **Call 108** web prompt, and **Call Rider** web prompt) are explicitly labeled. The **`Demo Mode — Fake data only`** badge remains visible in both development and production builds.

---

## Core Workflow & Features

**End-to-End Journey:** `book -> consult -> prescription -> pharmacist approval -> delivery confirmed by OTP`

- **5 Role-Based Workspaces (Server-Side RBAC):** `patient`, `doctor`, `pharmacist`, `rider`, and `admin`.
- **Multilingual UI (6 Languages):** Instant switch & persistence across English (`en`), Hindi (`hi`), Telugu (`te`), Tamil (`ta`), Malayalam (`ml`), and Kannada (`kn`) with bundled Noto Sans & Indic fonts.
- **Clinical Safety Rails:**
  - Pre-consultation emergency red-flag screening enforced on client and server (`#B3261E` **Call 108** hard stop).
  - Zero diagnosis or medicine recommendation from symptom notes or OCR scans.
  - Only **Admin-verified** doctors can appear to patients or sign prescriptions (showing registration number on consults, Rx screens, and PDFs).
  - Issued prescriptions are immutable in PostgreSQL; corrections create linked new versions (`v2`, `v3`), automatically hold prior unshipped/dispatched orders, and alert the pharmacist & patient.
  - **Schedule X, Narcotic, and Psychotropic drugs** are blocked from prescribing, ordering, and pharmacist approval. Only **Admins** can change medicine schedules, with every change logged.
- **Consultation & Prescriptions:** Live WebRTC video call with weak-internet **Audio-only** toggle (`ws` WebSocket signaling), automatic fallback to clearly labeled **Simulated Media Mode (Demo)** when camera/mic are absent, browser **Read aloud** (`speechSynthesis` with clear fallback message when no OS voice exists for a language), and PDF downloads (`pdfkit`).
- **Pharmacy, Substitutes & Delivery OTP:**
  - Server-calculated totals, private uploaded prescriptions (JPG/PNG/PDF, magic-byte checked), **Cash on Delivery (COD)** and **Payment Test Mode (Simulated Demo)**.
  - Pharmacist review gate with exact-match (`same salt, strength, dosage form`) generic substitute confirmation requiring patient acceptance before approval.
  - Rider view isolates packet count and delivery address while hiding prescriptions and OTPs. Delivery OTP is HMAC-hashed + AES-256-GCM encrypted, limited to `5` attempts (unlockable only by Pharmacist/Admin with a logged reason), single-use, and prevents step skipping.
- **Browser-Local Label OCR (`/scan`):** Uses self-hosted `tesseract.js` WebWorker + WASM + English traineddata inside `client/public/ocr/`. Shows low-confidence warnings (`< 75%`), requires user review & explicit confirmation before saving confirmed label text, displays `"Text read from your label. Ask a pharmacist before ordering."`, and returns zero product matches, generic claims, or dosage suggestions.
- **Read-Only Audit & Safety Logs:** PostgreSQL triggers (`BEFORE UPDATE OR DELETE`) and HTTP `405` guards keep `audit_logs` and `safety_events` strictly append-only and scrubbed of passwords, tokens, and OTPs.

---

## Prerequisites & Local Setup

- **Node.js** 20+ and **npm**
- **PostgreSQL 16** — either Docker Desktop (`postgres:16-alpine`) or local PostgreSQL 16 binary installation (`%USERPROFILE%\RuralCare-pg16`).

### Option A — Local PostgreSQL 16 (Windows, `%USERPROFILE%\RuralCare-pg16`)

```powershell
# Start PostgreSQL on port 5432
"$env:USERPROFILE\RuralCare-pg16\pgsql\bin\pg_ctl.exe" -D "$env:USERPROFILE\RuralCare-pg16\pgdata" -l "$env:USERPROFILE\RuralCare-pg16\postgres.log" -o "-p 5432" start

# Check readiness or stop cleanly
"$env:USERPROFILE\RuralCare-pg16\pgsql\bin\pg_isready.exe" -h localhost -p 5432
"$env:USERPROFILE\RuralCare-pg16\pgsql\bin\pg_ctl.exe" -D "$env:USERPROFILE\RuralCare-pg16\pgdata" stop
```

### Option B — Docker Desktop (`postgres:16-alpine`)

```bash
docker compose up -d postgres
```

### Install, Migrate, Seed & Run Locally

```bash
# 1. Configure environment variables (never commit .env)
cp .env.example .env

# 2. Install root, server, and client dependencies
npm install
npm --prefix server install
npm --prefix client install

# 3. Apply all SQL migrations & seed synthetic Demo data
npm run db:migrate
npm run db:seed

# 4. Start API + WebSocket server (port 4000) and Vite client (port 5173)
npm run dev
```

Open `http://localhost:5173`.

---

## Demo Logins (All 5 Roles)

- **Local Development Password:** `Demo@RuralCare1` (one-click Demo buttons appear **only in development** `import.meta.env.DEV` and are automatically stripped from production builds).
- **Hosted / Production Password:** Set via the **`DEMO_PASSWORD`** environment variable on the server (`seed.ts` hashes `process.env.DEMO_PASSWORD` on startup). Keep strong credentials out of git and frontend assets.

| Role | Name | Email | Phone | Workspace / Notes |
|---|---|---|---|---|
| **Patient** | Lakshmi Devi (Demo) | `patient@ruralcare.demo` | `+919000000001` | `/` · 3 family profiles pre-seeded |
| **Patient 2** | Ramesh Kumar (Demo) | `patient2@ruralcare.demo` | `+919000000002` | Used for RBAC isolation checks |
| **Doctor (Verified)** | Dr. Ananya Rao (Demo) | `doctor.a@ruralcare.demo` | `+919000000011` | `/doctor` · `DEMO-TSMC-40219` (Telugu, English) |
| **Doctor (Verified)** | Dr. Vikram Singh (Demo) | `doctor.b@ruralcare.demo` | `+919000000012` | `/doctor` · `DEMO-MCI-51824` (Hindi, English) |
| **Doctor (Pending)** | Dr. Meera Nair (Demo) | `doctor.c@ruralcare.demo` | `+919000000013` | Requires Admin verification first (`DEMO-KMC-60931`) |
| **Pharmacist** | Suresh Patel (Demo) | `pharmacist@ruralcare.demo` | `+919000000021` | `/pharmacist` · Rx gate & exact generic substitutes |
| **Rider** | Kiran Goud (Demo) | `rider@ruralcare.demo` | `+919000000031` | `/rider` · Delivery dispatch & 4-digit OTP confirm |
| **Rider 2** | Vikram Rider (Demo) | `rider2@ruralcare.demo` | `+919000000032` | `/rider` · Secondary rider for assignment isolation |
| **Admin** | Priya Sharma (Demo) | `admin@ruralcare.demo` | `+919000000041` | `/admin` · Doctor verification, schedules & logs |

---

## Automated Tests

```bash
# Build server TypeScript + production Vite bundle
npm run build

# API integration, RBAC, security headers, PDF, OTP & immutable log tests (Vitest + Supertest)
npm run test:api

# Full Playwright E2E, 5-role workflow, 6-language, 390px/1280px responsive & WCAG AA accessibility tests
npm run test:e2e
```

To run the Playwright suite against a local production build or a live HTTPS Render URL:

```powershell
$env:PLAYWRIGHT_BASE_URL="https://your-service.onrender.com"
$env:DEMO_PASSWORD="<your-render-demo-password>"
$env:EXPECT_PROD_LOGIN="true"
npm run test:e2e
```

---

## Free-Tier Deployment on Render (`render.yaml`)

RuralCare runs cleanly on Render using **1 Free PostgreSQL database** and **1 Free Node Web Service** serving both the API/WebSocket server and the compiled React SPA (`client/dist`):

1. Push this repository to a **private GitHub repository** (verify `.env` and `server/private_uploads/` are never committed).
2. In Render Dashboard, create **New -> Blueprint** connected to your private repo (reads [`render.yaml`](./render.yaml)), or manually create:
   - **PostgreSQL (Free tier):** `ruralcare-db`
   - **Web Service (Free tier, Node):**
     - **Build Command:** `npm --prefix server install --include=dev && npm --prefix client install --include=dev && npm run build`
     - **Start Command:** `npm run db:migrate:prod && npm run db:seed:prod && npm run start`
     - **Health Check Path:** `/api/health`
     - **Environment Variables:**
       - `NODE_ENV=production`
       - `DATABASE_URL` (internal Render PostgreSQL connection string)
       - `DATABASE_SSL=auto`
       - `CLIENT_ORIGIN=https://<your-service>.onrender.com`
       - `JWT_SECRET` (new strong 64+ hex char random secret)
       - `OTP_HMAC_SECRET` (new strong 64+ hex char random secret)
       - `OTP_ENCRYPTION_KEY` (new strong 64-char hex 32-byte key)
       - `DEMO_PASSWORD` (new strong demo account password — never `Demo@RuralCare1`)
3. Open `https://<your-service>.onrender.com` and verify `/api/health` returns `{"status":"ok","database":"connected"}`.

---

## 5-Minute Live Demo Script

See [`DEMO_SCRIPT.md`](./DEMO_SCRIPT.md) for the timed 5-minute walkthrough covering all 5 roles, multilingual UI, emergency 108 stop, consultation + Rx PDF, generic substitute approval, OTP delivery, and client-side OCR.

---

## Known Limitations (Free Tier & Demo Scope)

- **Synthetic Demo Data:** No real medical records, real doctors, ABDM/HPR live lookup, or real payment/SMS gateways.
- **Render Free Tier Cold Starts & Ephemeral Disk:** Free Web Services sleep after 15 minutes of inactivity (~30–50s wake latency on first hit), and private uploaded Rx files written to local disk reset on service redeploy/restart (production would use private S3/GCS object storage). Free Render PostgreSQL instances also have time-limited retention per Render's free plan policy.
- **Peer-to-Peer WebRTC Without TURN:** Uses public STUN (`stun:stun.l.google.com:19302`) cleanly over WebSocket signaling on `wss://`; symmetric corporate NATs without TURN fall back to simulated/audio status testing unless an open-source `coturn` relay is added.
- **Read Aloud Voices:** Depends on OS/browser installed TTS voices per Indic language; RuralCare displays an explicit notice directing users to download the PDF when a browser lacks a language voice.
