# RuralCare (Demo)

Simple, secure telemedicine and medicine delivery web application for rural India.

> **Note:** All users, doctors, registration numbers, medicines, and transactions in this repository are synthetic **(Demo)** data. Simulated features (Payment Test Mode, Demo Call Simulator, web Call 108 / Call Rider triggers) are clearly labeled.

---

## Prerequisites

- **Node.js** 20+ (tested with Node 26 + npm 11)
- **PostgreSQL 16** — either:
  - **Local PostgreSQL 16 (Windows, active setup):** Installed in `C:\Users\hp\RuralCare-pg16` (`pgsql\` binaries + `pgdata\` cluster)
  - **Docker Desktop (optional, requires WSL2 enabled):** `postgres:16-alpine` via `docker-compose.yml`

---

## Starting PostgreSQL

### Option A — Local PostgreSQL 16 (`C:\Users\hp\RuralCare-pg16`)

Start PostgreSQL in a terminal (or background) with `pg_ctl`:

```powershell
C:\Users\hp\RuralCare-pg16\pgsql\bin\pg_ctl.exe -D C:\Users\hp\RuralCare-pg16\pgdata -l C:\Users\hp\RuralCare-pg16\postgres.log -o "-p 5432" start
```

Check readiness or stop it cleanly:

```powershell
C:\Users\hp\RuralCare-pg16\pgsql\bin\pg_isready.exe -h localhost -p 5432
C:\Users\hp\RuralCare-pg16\pgsql\bin\pg_ctl.exe -D C:\Users\hp\RuralCare-pg16\pgdata stop
```

### Option B — Docker Desktop (`postgres:16-alpine`)

If WSL2 is enabled and Docker Desktop is running:

```bash
docker compose up -d postgres
```

---

## Local Setup Commands

```bash
# 1. Start PostgreSQL using Option A or Option B above

# 2. Create .env from .env.example (update secrets if needed)
cp .env.example .env

# 3. Install dependencies (root, server, client)
npm install
npm --prefix server install
npm --prefix client install

# 4. Run database migrations & seed Demo data
npm run db:migrate
npm run db:seed

# 5. Start backend API (port 4000) and Vite frontend (port 5173)
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## Demo Logins (All Roles)

Shared Demo password for seeded accounts: `Demo@RuralCare1`

| Role | Name | Email | Phone | Notes |
|---|---|---|---|---|
| **Patient** | Lakshmi Devi (Demo) | `patient@ruralcare.demo` | `+919000000001` | Pre-seeded with 3 family profiles |
| **Patient 2** | Ramesh Kumar (Demo) | `patient2@ruralcare.demo` | `+919000000002` | Used for RBAC isolation tests |
| **Doctor (Verified)** | Dr. Ananya Rao (Demo) | `doctor.a@ruralcare.demo` | `+919000000011` | General physician · `DEMO-TSMC-40219` |
| **Doctor (Verified)** | Dr. Vikram Singh (Demo) | `doctor.b@ruralcare.demo` | `+919000000012` | Child specialist · `DEMO-MCI-51824` |
| **Doctor (Pending)** | Dr. Meera Nair (Demo) | `doctor.c@ruralcare.demo` | `+919000000013` | Pending Admin verification · `DEMO-KMC-60931` |
| **Pharmacist** | Suresh Patel (Demo) | `pharmacist@ruralcare.demo` | `+919000000021` | Prescription verification & substitution |
| **Rider** | Kiran Goud (Demo) | `rider@ruralcare.demo` | `+919000000031` | Delivery & 4-digit OTP confirmation |
| **Admin** | Priya Sharma (Demo) | `admin@ruralcare.demo` | `+919000000041` | Doctor verification & compliance audit |

---

## Implementation Status

- **Phase 1 (Current):** Workspace, Docker PostgreSQL schema & Demo seed, Auth & RBAC, Consents, Family profiles, 6-language i18n (`en`, `hi`, `te`, `ta`, `ml`, `kn`), Home UI (`RuralCare UI UX Concept.pdf`), Call 108 modal, Admin Doctor Verification.
- **Phases 2–6:** Consultation booking & WebRTC video/audio call, Doctor prescriptions & PDF/Read aloud, Medicine catalogue & Checkout (COD + Payment Test Mode), Pharmacist approval & Generic substitutes, Rider OTP delivery, OCR Label Scanner, Full E2E/A11y/Security suite, Deployment guide & 5-minute demo script.
