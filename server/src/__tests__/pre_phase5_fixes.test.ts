import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { pool } from '../db/pool.js';
import { DEMO_PASSWORD, runSeed } from '../db/seed.js';

const app = createApp();

async function bookAndPrescribe(
  patient: ReturnType<typeof request.agent>,
  doctor: ReturnType<typeof request.agent>,
  doctorId: string,
  familyMemberId: string,
  medicineId: string,
  quantity = 2
) {
  const consentRes = await patient
    .post('/api/consents')
    .send({ consentType: 'TELEMEDICINE_CONSULT', language: 'en', accepted: true });
  const screenRes = await patient
    .post('/api/safety/emergency-check')
    .send({ redFlags: [], confirmedNoEmergency: true });
  const consultRes = await patient.post('/api/consultations').send({
    doctorUserId: doctorId,
    familyMemberId,
    callMode: 'AUDIO_ONLY',
    screeningId: screenRes.body.screeningId,
    consentId: consentRes.body.consent.id
  });
  const consultationId = consultRes.body.consultation.id as string;

  const rxRes = await doctor.post('/api/prescriptions').send({
    consultationId,
    items: [
      {
        medicineId,
        schedulePattern: 'Morning and night',
        foodInstruction: 'after food',
        durationDays: 5,
        quantity
      }
    ]
  });
  return { consultationId, rxId: rxRes.body.prescriptionId as string };
}

describe('Pre-Phase 5 Fixes: OTP Reissue, Held Order Cancel/Reorder & Post-Dispatch Rx Correction Hold', () => {
  beforeAll(async () => {
    await runMigrations();
    await runSeed();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('Fix 1: allows pharmacist or admin (never patient/rider) to issue a new OTP after 5-attempt lockout with a logged reason', async () => {
    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const pharm = request.agent(app);
    await pharm.post('/api/auth/login').send({ identifier: 'pharmacist@ruralcare.demo', password: DEMO_PASSWORD });

    const admin = request.agent(app);
    await admin.post('/api/auth/login').send({ identifier: 'admin@ruralcare.demo', password: DEMO_PASSWORD });

    const rider1 = request.agent(app);
    await rider1.post('/api/auth/login').send({ identifier: 'rider@ruralcare.demo', password: DEMO_PASSWORD });

    const rider1Id = (await pharm.get('/api/pharmacist/riders')).body.riders.find(
      (r: { full_name: string }) => r.full_name.includes('Kiran')
    ).id as string;

    const meds = (await request(app).get('/api/medicines')).body.medicines as {
      id: string;
      brand_name: string;
    }[];
    const paracare = meds.find((m) => m.brand_name.includes('Paracare 500'))!;

    const consentId = (
      await p1.post('/api/consents').send({ consentType: 'PRESCRIPTION_ORDER', language: 'en', accepted: true })
    ).body.consent.id as string;

    const ordRes = await p1.post('/api/orders').send({
      items: [{ medicineId: paracare.id, quantity: 1 }],
      consentId,
      paymentMethod: 'COD',
      deliveryAddress: '7 Reissue Test Lane',
      deliveryPhone: '+919000000001'
    });
    const orderId = ordRes.body.order.id as string;
    const originalOtp = ordRes.body.order.delivery_code as string;
    const wrongOtp = originalOtp === '0000' ? '1111' : '0000';

    await pharm.post(`/api/pharmacist/orders/${orderId}/decision`).send({
      decision: 'APPROVE',
      riderUserId: rider1Id
    });
    await rider1.post(`/api/rider/orders/${orderId}/dispatch`).send({});

    // Reissue MUST fail before lockout (otp_attempts < 5)
    const earlyReissue = await pharm
      .post(`/api/pharmacist/orders/${orderId}/reissue-otp`)
      .send({ reason: 'Early test attempt' });
    expect(earlyReissue.status).toBe(409);

    // Trigger 5 failed attempts
    for (let i = 0; i < 5; i++) {
      await rider1.post(`/api/rider/orders/${orderId}/confirm-delivery`).send({ otp: wrongOtp });
    }
    const lockedTry = await rider1
      .post(`/api/rider/orders/${orderId}/confirm-delivery`)
      .send({ otp: originalOtp });
    expect(lockedTry.status).toBe(429);

    // Patient and rider cannot reissue OTP
    expect(
      (await p1.post(`/api/pharmacist/orders/${orderId}/reissue-otp`).send({ reason: 'hack' })).status
    ).toBe(403);
    expect(
      (await rider1.post(`/api/admin/orders/${orderId}/reissue-otp`).send({ reason: 'hack' })).status
    ).toBe(403);

    // Empty reason rejected
    const missingReason = await pharm
      .post(`/api/pharmacist/orders/${orderId}/reissue-otp`)
      .send({ reason: '' });
    expect(missingReason.status).toBe(400);

    // Pharmacist issues replacement OTP with reason
    const reissueRes = await pharm
      .post(`/api/pharmacist/orders/${orderId}/reissue-otp`)
      .send({ reason: 'Patient locked OTP after 5 typos on doorstep' });
    expect(reissueRes.status).toBe(200);
    expect(reissueRes.body.order.otp_attempts).toBe(0);
    expect(JSON.stringify(reissueRes.body)).not.toMatch(/"delivery_code":/);

    // Patient sees fresh OTP and alert
    const detailAfterReissue = await p1.get(`/api/orders/${orderId}`);
    expect(detailAfterReissue.status).toBe(200);
    const reissuedOtp = detailAfterReissue.body.order.delivery_code as string;
    expect(reissuedOtp).toMatch(/^\d{4}$/);
    expect(
      detailAfterReissue.body.alerts.some((a: { alert_type: string }) => a.alert_type === 'OTP_REISSUED')
    ).toBe(true);

    // Lock out a second time and verify Admin can also reissue OTP cleanly
    const secondWrong = reissuedOtp === '2222' ? '3333' : '2222';
    for (let i = 0; i < 5; i++) {
      await rider1.post(`/api/rider/orders/${orderId}/confirm-delivery`).send({ otp: secondWrong });
    }
    const adminReissue = await admin
      .post(`/api/admin/orders/${orderId}/reissue-otp`)
      .send({ reason: 'Admin support verified caller after second lockout' });
    expect(adminReissue.status).toBe(200);
    expect(adminReissue.body.order.otp_attempts).toBe(0);

    const patientFinalOtp = (await p1.get(`/api/orders/${orderId}`)).body.order.delivery_code as string;
    const confirmRes = await rider1
      .post(`/api/rider/orders/${orderId}/confirm-delivery`)
      .send({ otp: patientFinalOtp });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.order.status).toBe('DELIVERED');

    // Audit log recorded reasons without exposing plaintext OTPs
    const auditRes = await pool.query(
      `SELECT actor_role, action, metadata FROM audit_logs WHERE entity_id = $1 AND action = 'OTP_REISSUED_AFTER_LOCKOUT' ORDER BY created_at ASC`,
      [orderId]
    );
    expect(auditRes.rows.length).toBe(2);
    expect(auditRes.rows[0].metadata.reason).toBe('Patient locked OTP after 5 typos on doorstep');
    expect(auditRes.rows[1].actor_role).toBe('admin');
    expect(JSON.stringify(auditRes.rows)).not.toContain(patientFinalOtp);
  });

  it('Fix 2: allows patient to cancel a held order, restores stock, and reorder using the new prescription version', async () => {
    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const p2 = request.agent(app);
    await p2.post('/api/auth/login').send({ identifier: 'patient2@ruralcare.demo', password: DEMO_PASSWORD });

    const docA = request.agent(app);
    await docA.post('/api/auth/login').send({ identifier: 'doctor.a@ruralcare.demo', password: DEMO_PASSWORD });

    const docsRes = await request(app).get('/api/doctors');
    const doctorAId = docsRes.body.doctors.find((d: { full_name: string }) => d.full_name.includes('Ananya Rao'))
      .id as string;
    const famId = (await p1.get('/api/family')).body.members[0].id as string;

    const medsBefore = (await request(app).get('/api/medicines')).body.medicines as {
      id: string;
      brand_name: string;
      stock_qty: number;
    }[];
    const amoxi = medsBefore.find((m) => m.brand_name.includes('Amoxirural 500'))!;
    const stockBefore = amoxi.stock_qty;

    const { rxId: v1Id } = await bookAndPrescribe(p1, docA, doctorAId, famId, amoxi.id, 3);
    const consentId = (
      await p1.post('/api/consents').send({ consentType: 'PRESCRIPTION_ORDER', language: 'en', accepted: true })
    ).body.consent.id as string;

    const oldOrderRes = await p1.post('/api/orders').send({
      items: [{ medicineId: amoxi.id, quantity: 3 }],
      prescriptionId: v1Id,
      consentId,
      paymentMethod: 'COD',
      deliveryAddress: '12 Cancel Reorder Rd',
      deliveryPhone: '+919000000001'
    });
    expect(oldOrderRes.status).toBe(201);
    const oldOrderId = oldOrderRes.body.order.id as string;

    // Doctor corrects v1 -> v2, putting oldOrder on hold
    const corrRes = await docA.post(`/api/prescriptions/${v1Id}/correction`).send({
      correctionReason: 'Updated duration to 7 days',
      items: [
        {
          medicineId: amoxi.id,
          schedulePattern: 'Morning and night',
          foodInstruction: 'after food',
          durationDays: 7,
          quantity: 4
        }
      ]
    });
    expect(corrRes.status).toBe(201);
    const v2Id = corrRes.body.prescriptionId as string;

    // Patient 2 cannot cancel Patient 1's held order
    expect((await p2.post(`/api/orders/${oldOrderId}/cancel`).send({})).status).toBe(403);

    // Patient 1 cancels held order
    const cancelRes = await p1.post(`/api/orders/${oldOrderId}/cancel`).send({
      reason: 'Reordering with v2 prescription'
    });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.status).toBe('CANCELLED');
    expect(cancelRes.body.latestPrescriptionId).toBe(v2Id);

    // Stock from old order (3) restored cleanly
    const medsAfterCancel = (await request(app).get('/api/medicines')).body.medicines as {
      id: string;
      stock_qty: number;
    }[];
    const amoxiAfter = medsAfterCancel.find((m) => m.id === amoxi.id)!;
    expect(amoxiAfter.stock_qty).toBe(stockBefore);

    // Cannot cancel again
    expect((await p1.post(`/api/orders/${oldOrderId}/cancel`).send({})).status).toBe(409);

    // Reorder using v2 succeeds cleanly
    const reorderRes = await p1.post('/api/orders').send({
      items: [{ medicineId: amoxi.id, quantity: 4 }],
      prescriptionId: v2Id,
      consentId,
      paymentMethod: 'COD',
      deliveryAddress: '12 Cancel Reorder Rd',
      deliveryPhone: '+919000000001'
    });
    expect(reorderRes.status).toBe(201);
    expect(reorderRes.body.order.status).toBe('ORDER_PLACED');
  });

  it('Fix 3: holds OUT_FOR_DELIVERY orders on Rx correction, alerts pharmacist & patient, blocks OTP until pharmacist reviews', async () => {
    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const docA = request.agent(app);
    await docA.post('/api/auth/login').send({ identifier: 'doctor.a@ruralcare.demo', password: DEMO_PASSWORD });

    const pharm = request.agent(app);
    await pharm.post('/api/auth/login').send({ identifier: 'pharmacist@ruralcare.demo', password: DEMO_PASSWORD });

    const rider1 = request.agent(app);
    await rider1.post('/api/auth/login').send({ identifier: 'rider@ruralcare.demo', password: DEMO_PASSWORD });

    const rider1Id = (await pharm.get('/api/pharmacist/riders')).body.riders.find(
      (r: { full_name: string }) => r.full_name.includes('Kiran')
    ).id as string;

    const docsRes = await request(app).get('/api/doctors');
    const doctorAId = docsRes.body.doctors.find((d: { full_name: string }) => d.full_name.includes('Ananya Rao'))
      .id as string;
    const famId = (await p1.get('/api/family')).body.members[0].id as string;

    const meds = (await request(app).get('/api/medicines')).body.medicines as {
      id: string;
      brand_name: string;
    }[];
    const gluco = meds.find((m) => m.brand_name.includes('Glucorural 500'))!;

    // Scenario A: Post-dispatch hold -> Pharmacist clears for delivery -> Rider completes OTP
    const { rxId: v1A } = await bookAndPrescribe(p1, docA, doctorAId, famId, gluco.id, 2);
    const consentId = (
      await p1.post('/api/consents').send({ consentType: 'PRESCRIPTION_ORDER', language: 'en', accepted: true })
    ).body.consent.id as string;

    const ordARes = await p1.post('/api/orders').send({
      items: [{ medicineId: gluco.id, quantity: 2 }],
      prescriptionId: v1A,
      consentId,
      paymentMethod: 'COD',
      deliveryAddress: '99 Dispatched Hold Road',
      deliveryPhone: '+919000000001'
    });
    const orderAId = ordARes.body.order.id as string;
    const otpA = ordARes.body.order.delivery_code as string;

    await pharm.post(`/api/pharmacist/orders/${orderAId}/decision`).send({
      decision: 'APPROVE',
      riderUserId: rider1Id
    });
    await rider1.post(`/api/rider/orders/${orderAId}/dispatch`).send({});

    // Doctor corrects v1A AFTER order is OUT_FOR_DELIVERY
    const corrA = await docA.post(`/api/prescriptions/${v1A}/correction`).send({
      correctionReason: 'Updated timing instruction post-dispatch',
      items: [
        {
          medicineId: gluco.id,
          schedulePattern: 'After breakfast',
          foodInstruction: 'with food',
          durationDays: 5,
          quantity: 2
        }
      ]
    });
    expect(corrA.status).toBe(201);

    // Pharmacist receives urgent alert + sees post_dispatch_hold
    const pharmQueue = await pharm.get('/api/pharmacist/orders');
    expect(pharmQueue.status).toBe(200);
    expect(
      pharmQueue.body.alerts.some(
        (a: { order_id: string; alert_type: string; is_acknowledged: boolean }) =>
          a.order_id === orderAId &&
          a.alert_type === 'POST_DISPATCH_RX_CORRECTED' &&
          a.is_acknowledged === false
      )
    ).toBe(true);
    const heldOrderInPharm = pharmQueue.body.orders.find((o: { id: string }) => o.id === orderAId);
    expect(heldOrderInPharm.is_rx_on_hold).toBe(true);
    expect(heldOrderInPharm.post_dispatch_hold).toBe(true);

    // Patient receives alert on GET /api/orders/:id
    const patDetail = await p1.get(`/api/orders/${orderAId}`);
    expect(patDetail.body.order.is_rx_on_hold).toBe(true);
    expect(patDetail.body.order.post_dispatch_hold).toBe(true);
    expect(
      patDetail.body.alerts.some(
        (a: { alert_type: string }) => a.alert_type === 'POST_DISPATCH_RX_CORRECTED'
      )
    ).toBe(true);

    // Rider sees safe hold flag without rx_hold_reason / Rx leakage, and valid OTP is BLOCKED
    const riderQueue = await rider1.get('/api/rider/orders');
    const riderCard = riderQueue.body.orders.find((o: { id: string }) => o.id === orderAId);
    expect(riderCard.is_rx_on_hold).toBe(true);
    expect(riderCard.hold_notice).toContain('Delivery paused');
    expect(riderCard).not.toHaveProperty('rx_hold_reason');

    const blockedConfirm = await rider1
      .post(`/api/rider/orders/${orderAId}/confirm-delivery`)
      .send({ otp: otpA });
    expect(blockedConfirm.status).toBe(409);

    // Pharmacist reviews post-dispatch hold -> clears for delivery
    const clearRes = await pharm.post(`/api/pharmacist/orders/${orderAId}/review-hold`).send({
      decision: 'CLEAR_FOR_DELIVERY',
      note: 'Same tablet strength and quantity; informed patient of timing note'
    });
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.order.is_rx_on_hold).toBe(false);

    // Patient gets clearance alert and Rider can now confirm with OTP
    const patCleared = await p1.get(`/api/orders/${orderAId}`);
    expect(
      patCleared.body.alerts.some((a: { alert_type: string }) => a.alert_type === 'POST_DISPATCH_CLEARED')
    ).toBe(true);

    const deliverAfterClear = await rider1
      .post(`/api/rider/orders/${orderAId}/confirm-delivery`)
      .send({ otp: otpA });
    expect(deliverAfterClear.status).toBe(200);
    expect(deliverAfterClear.body.order.status).toBe('DELIVERED');

    // Scenario B: Dispatched order -> Rx corrected -> Pharmacist recalls/rejects
    const { rxId: v1B } = await bookAndPrescribe(p1, docA, doctorAId, famId, gluco.id, 1);
    const ordBRes = await p1.post('/api/orders').send({
      items: [{ medicineId: gluco.id, quantity: 1 }],
      prescriptionId: v1B,
      consentId,
      paymentMethod: 'COD',
      deliveryAddress: '100 Dispatched Recall Rd',
      deliveryPhone: '+919000000001'
    });
    const orderBId = ordBRes.body.order.id as string;
    const otpB = ordBRes.body.order.delivery_code as string;

    await pharm.post(`/api/pharmacist/orders/${orderBId}/decision`).send({
      decision: 'APPROVE',
      riderUserId: rider1Id
    });
    await rider1.post(`/api/rider/orders/${orderBId}/dispatch`).send({});
    await docA.post(`/api/prescriptions/${v1B}/correction`).send({
      correctionReason: 'Switched to different therapy',
      items: [
        {
          medicineId: meds.find((m) => m.brand_name.includes('Paracare 500'))!.id,
          schedulePattern: 'SOS',
          foodInstruction: 'after food',
          durationDays: 3,
          quantity: 1
        }
      ]
    });

    const recallRes = await pharm.post(`/api/pharmacist/orders/${orderBId}/review-hold`).send({
      decision: 'RECALL_REJECT',
      note: 'Medicine therapy changed on v2; packet recalled from rider'
    });
    expect(recallRes.status).toBe(200);
    expect(recallRes.body.order.status).toBe('PHARMACIST_REJECTED');

    // Rider cannot confirm recalled order even with valid OTP
    const blockedRecalled = await rider1
      .post(`/api/rider/orders/${orderBId}/confirm-delivery`)
      .send({ otp: otpB });
    expect(blockedRecalled.status).toBe(409);
  });
});
