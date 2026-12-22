# RuralCare — 5-Minute Guided Demo Script

Use this script for a crisp 5-minute walkthrough of the end-to-end RuralCare journey (`book -> consult -> prescription -> pharmacist approval -> OTP delivery`) plus clinical safety controls.

> **Before starting:** Open `http://localhost:5173` (local dev) or your live HTTPS Render URL. Have a second browser profile/incognito window ready for Doctor/Pharmacist/Rider sign-ins (in production builds, enter the `DEMO_PASSWORD` set in environment variables).

---

## 0:00 – 0:45 · Home Screen, Multilingual Switch & Safety Framing

1. Open `/` (`Hello · How can we help?`). Point out the persistent **`Demo Mode — Fake data only`** badge, large teal touch targets (`#0B6B5D`), and clean top header (`Home`, `Doctors`, `Medicines`, `My family`, `Language`, red **`Call 108`** reserved strictly for emergencies).
2. Switch the **Language** dropdown to **Telugu (`తెలుగు`)** or **Hindi (`हिन्दी`)**; refresh the browser to show the language choice persists, then switch back to **English** (or leave regional language active).
3. Click **`Call 108`** briefly to show the simulated ambulance dialog, then close it.

---

## 0:45 – 1:40 · Patient Safety Screening, Emergency Stop & Consultation Booking

1. Sign in as **Patient** (`patient@ruralcare.demo`).
2. Visit **`Doctors`** (`/doctors`) — show that only Admin-verified `(Demo)` doctors appear with visible registration numbers (`DEMO-TSMC-40219`), while pending doctor `Dr. Meera Nair (Demo)` is hidden.
3. Select **Dr. Ananya Rao (Demo)** -> click **`Audio call`** (weak-internet mode).
4. **Safety Stop Demo (15s):** In Step 2 (Emergency safety check), check **`Chest pain or pressure`** -> **`Continue`** -> show booking hard-stops immediately with **`#B3261E` Stop — Call 108 Immediately** and zero diagnosis or medicine guesses.
5. Click **`Start safety check again`**, select **`None of these apply — continue to booking`**, accept telemedicine **Consent**, and enter the live **Consultation room**.

---

## 1:40 – 2:30 · Doctor Consultation, Controlled Drug Block & Digital Prescription PDF

1. In a separate window/incognito tab, sign in as **Doctor** (`doctor.a@ruralcare.demo`), open **`Doctor queue`** (`/doctor`), and join the exact same consultation room (`WebSocket` peer connected indicator updates live).
   *(Optional 5s security check: opening that consultation URL as `patient2@ruralcare.demo` is blocked with Access Denied.)*
2. Click **`Write prescription`**. Point out the info banner blocking **Schedule X / Narcotic / Psychotropic** drugs from being prescribed.
3. Select **`Amoxirural 500 (Demo)`**, set quantity `2`, sign & issue **`Version 1`**.
4. Open **`Download PDF`** (verify registration number `DEMO-TSMC-40219` is stamped) and test **`Read aloud`** (if the OS lacks a regional voice, show the clear missing-voice notice).

---

## 2:30 – 3:50 · Checkout, Pharmacist Review, Generic Substitute & OTP Delivery

1. On the **Patient** screen, open the prescription -> click **`Order these medicines`** -> choose **Cash on Delivery (COD)** (note **Payment Test Mode** is also supported), accept consent, and click **`Place order`**.
2. Show the Concept Page 4 tracking layout (**Steps 1–4** + 4-digit **`Delivery code`**). Note that Patient **cannot** skip directly to delivery.
3. Switch to **Pharmacist** (`pharmacist@ruralcare.demo`) on `/pharmacist`:
   - Click **`Suggest generic substitute`** on the order.
   - Select **`Amoxicillin Generic 500 (Demo)`** (`same Amoxicillin 500 mg capsule`, lower price ₹52.00 vs ₹95.00), check the exact-salt confirmation box, and send to patient (note **`Approve order`** remains disabled until patient accepts).
4. Back as **Patient**, reload the order and click **`Accept substitute`** — point out the server-recalculated total updates cleanly (`₹104.00`).
5. As **Pharmacist**, reload, assign rider **Kiran Goud (Demo)**, and click **`Approve order`**.
6. Switch to **Rider** (`rider@ruralcare.demo`) on `/rider`:
   - Point out strict privacy: Rider sees only `2 item(s) in sealed packet`, address, and `Collect ₹104.00` — **no prescription and no delivery OTP**.
   - Click **`Mark out for delivery`**. Show Patient's Page 4 now reads **`Your order is on the way`** with Steps 1–3 filled.
   - Enter a wrong OTP (`0000`) to show the remaining-attempts alert (locks at 5 tries), then enter the Patient's real 4-digit **`Delivery code`** -> click **`Confirm delivery with OTP`** (`DELIVERED`, `COD_COLLECTED`, OTP cleared on Patient's screen).

---

## 3:50 – 4:35 · Browser-Local Medicine Label OCR Scanner

1. As **Patient**, open **`Scan a medicine`** (`/scan`).
2. Upload a real medicine label image (e.g. `tests/fixtures/real-amoxicillin.jpg`). Point out `tesseract.js` executes strictly locally inside the browser.
3. Highlight the **low-confidence warning** and disabled **`Confirm label text`** button — no product matches, no generic claims, no dosage advice, and no `Add to cart`.
4. Check the label-accuracy confirmation box and confirm -> show **`"Text read from your label. Ask a pharmacist before ordering."`**.

---

## 4:35 – 5:00 · Admin Console & Read-Only Audit / Safety Logs

1. Sign in as **Admin** (`admin@ruralcare.demo`) on `/admin`.
2. Show **`Doctor verification`** (where pending `Dr. Meera Nair (Demo)` can be verified), **`Medicines & schedules`** (admin-only Schedule `OTC`/`H`/`H1`/`X` controls with required logged reasons), and **`Audit & safety logs`** displaying read-only PostgreSQL-immutable logs containing zero passwords or OTPs.
