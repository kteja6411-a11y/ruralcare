import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { pool } from '../db/pool.js';
import { DEMO_PASSWORD, runSeed } from '../db/seed.js';

const app = createApp();

// Minimal valid 1x1 PNG binary
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

describe('Phase 3 API: Prescriptions, Versioning, PDF, Uploads, Controlled Drug Blocks & Server Pricing', () => {
  beforeAll(async () => {
    await runMigrations();
    await runSeed();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('enforces doctor assignment, blocks Schedule X/narcotic/psychotropic, enforces immutable versioning & strict Rx/PDF RBAC', async () => {
    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const p2 = request.agent(app);
    await p2.post('/api/auth/login').send({ identifier: 'patient2@ruralcare.demo', password: DEMO_PASSWORD });

    const docA = request.agent(app);
    await docA.post('/api/auth/login').send({ identifier: 'doctor.a@ruralcare.demo', password: DEMO_PASSWORD });

    const docB = request.agent(app);
    await docB.post('/api/auth/login').send({ identifier: 'doctor.b@ruralcare.demo', password: DEMO_PASSWORD });

    const docPending = request.agent(app);
    await docPending.post('/api/auth/login').send({ identifier: 'doctor.c@ruralcare.demo', password: DEMO_PASSWORD });

    const pharm = request.agent(app);
    await pharm.post('/api/auth/login').send({ identifier: 'pharmacist@ruralcare.demo', password: DEMO_PASSWORD });

    const rider = request.agent(app);
    await rider.post('/api/auth/login').send({ identifier: 'rider@ruralcare.demo', password: DEMO_PASSWORD });

    // Book consultation for Patient 1 with Doctor A
    const docsRes = await request(app).get('/api/doctors');
    const doctorAObj = docsRes.body.doctors.find((d: { full_name: string }) => d.full_name.includes('Ananya Rao'));
    const famRes = await p1.get('/api/family');
    const famId = famRes.body.members[0].id as string;
    const consentRes = await p1
      .post('/api/consents')
      .send({ consentType: 'TELEMEDICINE_CONSULT', language: 'en', accepted: true });
    const screenRes = await p1
      .post('/api/safety/emergency-check')
      .send({ redFlags: [], confirmedNoEmergency: true });
    const bookRes = await p1.post('/api/consultations').send({
      doctorUserId: doctorAObj.id,
      familyMemberId: famId,
      callMode: 'VIDEO',
      screeningId: screenRes.body.screeningId,
      consentId: consentRes.body.consent.id
    });
    const consultationId = bookRes.body.consultation.id as string;

    const medsRes = await request(app).get('/api/medicines');
    const meds = medsRes.body.medicines as {
      id: string;
      brand_name: string;
      schedule_class: string;
      is_blocked_controlled: boolean;
      requires_prescription: boolean;
      price_inr: string;
    }[];

    const rxMed = meds.find((m) => m.brand_name.includes('Amoxirural 500'))!;
    const otcMed = meds.find((m) => m.brand_name.includes('Paracare 500'))!;
    const schedXMed = meds.find((m) => m.schedule_class === 'X')!;
    const narcoticMed = meds.find((m) => m.schedule_class === 'NARCOTIC')!;
    const psychoMed = meds.find((m) => m.schedule_class === 'PSYCHOTROPIC')!;

    // 1. Unverified (pending) doctor cannot prescribe
    const pendingAttempt = await docPending.post('/api/prescriptions').send({
      consultationId,
      items: [
        {
          medicineId: rxMed.id,
          schedulePattern: 'Morning and night',
          foodInstruction: 'after food',
          durationDays: 5,
          quantity: 10
        }
      ]
    });
    expect(pendingAttempt.status).toBe(403);

    // 2. Doctor B (verified, but NOT assigned to this consultation) cannot prescribe
    const wrongDocAttempt = await docB.post('/api/prescriptions').send({
      consultationId,
      items: [
        {
          medicineId: rxMed.id,
          schedulePattern: 'Morning and night',
          foodInstruction: 'after food',
          durationDays: 5,
          quantity: 10
        }
      ]
    });
    expect(wrongDocAttempt.status).toBe(403);

    // 3. Schedule X, Narcotic, and Psychotropic drugs are blocked in prescriptions
    for (const controlled of [schedXMed, narcoticMed, psychoMed]) {
      const blockedRes = await docA.post('/api/prescriptions').send({
        consultationId,
        items: [
          {
            medicineId: controlled.id,
            schedulePattern: 'Once daily',
            foodInstruction: 'after food',
            durationDays: 3,
            quantity: 3
          }
        ]
      });
      expect(blockedRes.status).toBe(422);
    }

    // 4. Assigned verified Doctor A issues v1 prescription
    const v1Res = await docA.post('/api/prescriptions').send({
      consultationId,
      generalAdvice: 'Drink warm fluids and rest (Demo)',
      items: [
        {
          medicineId: rxMed.id,
          schedulePattern: 'Morning and night',
          foodInstruction: 'after food',
          durationDays: 5,
          quantity: 10
        }
      ]
    });
    expect(v1Res.status).toBe(201);
    expect(v1Res.body.version).toBe(1);
    const rxV1Id = v1Res.body.prescriptionId as string;

    // 5. Issued prescriptions cannot be edited/deleted or duplicated
    const putEdit = await docA.put(`/api/prescriptions/${rxV1Id}`).send({ generalAdvice: 'Tampered' });
    expect(putEdit.status).toBe(405);
    const patchEdit = await docA.patch(`/api/prescriptions/${rxV1Id}`).send({ generalAdvice: 'Tampered' });
    expect(patchEdit.status).toBe(405);
    const delEdit = await docA.delete(`/api/prescriptions/${rxV1Id}`);
    expect(delEdit.status).toBe(405);

    const duplicatePost = await docA.post('/api/prescriptions').send({
      consultationId,
      items: [
        {
          medicineId: otcMed.id,
          schedulePattern: 'Morning',
          foodInstruction: 'after food',
          durationDays: 3,
          quantity: 3
        }
      ]
    });
    expect(duplicatePost.status).toBe(409);

    // Database trigger also blocks direct SQL mutation
    await expect(
      pool.query("UPDATE prescriptions SET general_advice = 'SQL tamper' WHERE id = $1", [rxV1Id])
    ).rejects.toThrow(/immutable/i);

    // 6. Correction creates a new version (v2) and marks v1 superseded
    const v2Res = await docA.post(`/api/prescriptions/${rxV1Id}/correction`).send({
      correctionReason: 'Adjust duration from 5 to 7 days (Demo)',
      generalAdvice: 'Complete full course (Demo)',
      items: [
        {
          medicineId: rxMed.id,
          schedulePattern: 'Morning and night',
          foodInstruction: 'after food',
          durationDays: 7,
          quantity: 14
        }
      ]
    });
    expect(v2Res.status).toBe(201);
    expect(v2Res.body.version).toBe(2);
    const rxV2Id = v2Res.body.prescriptionId as string;

    // 7. Strict access control for Rx JSON and PDF
    expect((await p1.get(`/api/prescriptions/${rxV2Id}`)).status).toBe(200);
    expect((await docA.get(`/api/prescriptions/${rxV2Id}`)).status).toBe(200);
    expect((await p2.get(`/api/prescriptions/${rxV2Id}`)).status).toBe(403);
    expect((await docB.get(`/api/prescriptions/${rxV2Id}`)).status).toBe(403);
    expect((await rider.get(`/api/prescriptions/${rxV2Id}`)).status).toBe(403);
    // Pharmacist cannot open before an order links it
    expect((await pharm.get(`/api/prescriptions/${rxV2Id}`)).status).toBe(403);

    // PDF download checks
    const p1Pdf = await p1.get(`/api/prescriptions/${rxV2Id}/pdf`);
    expect(p1Pdf.status).toBe(200);
    expect(p1Pdf.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(p1Pdf.body).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    expect((await p2.get(`/api/prescriptions/${rxV2Id}/pdf`)).status).toBe(403);
    expect((await rider.get(`/api/prescriptions/${rxV2Id}/pdf`)).status).toBe(403);
    expect((await docB.get(`/api/prescriptions/${rxV2Id}/pdf`)).status).toBe(403);

    // Once Patient 1 places an order with rxV2Id, Pharmacist CAN open rxV2Id
    const ordConsent = await p1
      .post('/api/consents')
      .send({ consentType: 'PRESCRIPTION_ORDER', language: 'en', accepted: true });
    const orderRes = await p1.post('/api/orders').send({
      items: [
        { medicineId: rxMed.id, quantity: 2, unit_price_inr: 0.01 },
        { medicineId: otcMed.id, quantity: 1, unit_price_inr: 0.01 }
      ],
      total_inr: 0.03,
      prescriptionId: rxV2Id,
      consentId: ordConsent.body.consent.id,
      paymentMethod: 'COD',
      deliveryAddress: '12 Main Road, Demo Village',
      deliveryPhone: '+919000000001'
    });
    expect(orderRes.status).toBe(201);
    const expectedTotal = (Number(rxMed.price_inr) * 2 + Number(otcMed.price_inr) * 1).toFixed(2);
    expect(orderRes.body.order.total_inr).toBe(expectedTotal);
    expect(orderRes.body.order.requires_pharmacist_approval).toBe(true);
    expect(orderRes.body.order.status).toBe('ORDER_PLACED');

    expect((await pharm.get(`/api/prescriptions/${rxV2Id}`)).status).toBe(200);
    expect((await pharm.get(`/api/prescriptions/${rxV2Id}/pdf`)).status).toBe(200);
  });

  it('validates uploaded prescriptions (type, magic bytes, size, privacy), blocks controlled orders, and simulates TEST_ONLINE payment', async () => {
    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const p2 = request.agent(app);
    await p2.post('/api/auth/login').send({ identifier: 'patient2@ruralcare.demo', password: DEMO_PASSWORD });

    const pharm = request.agent(app);
    await pharm.post('/api/auth/login').send({ identifier: 'pharmacist@ruralcare.demo', password: DEMO_PASSWORD });

    const rider = request.agent(app);
    await rider.post('/api/auth/login').send({ identifier: 'rider@ruralcare.demo', password: DEMO_PASSWORD });

    // 1. Reject disallowed MIME type
    const badMime = await p1
      .post('/api/uploads/prescription')
      .attach('rxFile', Buffer.from('<script>alert(1)</script>'), {
        filename: 'bad.svg',
        contentType: 'image/svg+xml'
      });
    expect(badMime.status).toBe(400);

    // 2. Reject spoofed MIME with invalid magic bytes
    const spoofed = await p1
      .post('/api/uploads/prescription')
      .attach('rxFile', Buffer.from('MZ_FAKE_EXECUTABLE'), {
        filename: 'fake.jpg',
        contentType: 'image/jpeg'
      });
    expect(spoofed.status).toBe(400);

    // 3. Reject oversized file (> 5 MB)
    const tooBig = Buffer.concat([VALID_PNG, Buffer.alloc(5 * 1024 * 1024 + 100)]);
    const bigRes = await p1
      .post('/api/uploads/prescription')
      .attach('rxFile', tooBig, { filename: 'big.png', contentType: 'image/png' });
    expect(bigRes.status).toBe(413);

    // 4. Valid PNG upload succeeds
    const validUpload = await p1
      .post('/api/uploads/prescription')
      .attach('rxFile', VALID_PNG, { filename: 'rx_demo.png', contentType: 'image/png' });
    expect(validUpload.status).toBe(201);
    const uploadedRxId = validUpload.body.uploadedRx.id as string;

    const medsRes = await request(app).get('/api/medicines');
    const meds = medsRes.body.medicines as {
      id: string;
      brand_name: string;
      schedule_class: string;
      price_inr: string;
    }[];
    const rxMed = meds.find((m) => m.brand_name.includes('Amoxirural 500'))!;
    const schedXMed = meds.find((m) => m.schedule_class === 'X')!;

    const consentRes = await p1
      .post('/api/consents')
      .send({ consentType: 'PRESCRIPTION_ORDER', language: 'en', accepted: true });
    const consentId = consentRes.body.consent.id as string;

    // 5. Controlled drug blocked in order
    const controlledOrder = await p1.post('/api/orders').send({
      items: [{ medicineId: schedXMed.id, quantity: 1 }],
      uploadedRxId,
      consentId,
      paymentMethod: 'COD',
      deliveryAddress: '12 Main Road, Demo Village',
      deliveryPhone: '+919000000001'
    });
    expect(controlledOrder.status).toBe(422);

    // 6. Rx medicine without prescription or upload rejected
    const missingRxOrder = await p1.post('/api/orders').send({
      items: [{ medicineId: rxMed.id, quantity: 1 }],
      consentId,
      paymentMethod: 'COD',
      deliveryAddress: '12 Main Road, Demo Village',
      deliveryPhone: '+919000000001'
    });
    expect(missingRxOrder.status).toBe(400);

    // 7. Patient 2 cannot hijack Patient 1's uploaded prescription
    const p2Consent = await p2
      .post('/api/consents')
      .send({ consentType: 'PRESCRIPTION_ORDER', language: 'hi', accepted: true });
    const hijackOrder = await p2.post('/api/orders').send({
      items: [{ medicineId: rxMed.id, quantity: 1 }],
      uploadedRxId,
      consentId: p2Consent.body.consent.id,
      paymentMethod: 'COD',
      deliveryAddress: '99 Other Street',
      deliveryPhone: '+919000000002'
    });
    expect(hijackOrder.status).toBe(403);

    // 8. Valid order with uploadedRxId & TEST_ONLINE payment
    const validOrder = await p1.post('/api/orders').send({
      items: [{ medicineId: rxMed.id, quantity: 2 }],
      uploadedRxId,
      consentId,
      paymentMethod: 'TEST_ONLINE',
      deliveryAddress: '12 Main Road, Demo Village',
      deliveryPhone: '+919000000001'
    });
    expect(validOrder.status).toBe(201);
    const orderId = validOrder.body.order.id as string;
    expect(validOrder.body.order.requires_pharmacist_approval).toBe(true);
    expect(validOrder.body.order.status).toBe('ORDER_PLACED');

    // Simulate test payment
    const payRes = await p1.post(`/api/orders/${orderId}/pay-test`).send({});
    expect(payRes.status).toBe(200);
    expect(payRes.body.order.payment_status).toBe('SIMULATED_PAID');

    // Private uploaded prescription download check
    expect((await p1.get(`/api/orders/${orderId}/uploaded-prescription`)).status).toBe(200);
    expect((await pharm.get(`/api/orders/${orderId}/uploaded-prescription`)).status).toBe(200);
    expect((await p2.get(`/api/orders/${orderId}/uploaded-prescription`)).status).toBe(403);
    expect((await rider.get(`/api/orders/${orderId}/uploaded-prescription`)).status).toBe(403);
  });
});
