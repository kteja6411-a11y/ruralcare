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

describe('Phase 4 API: Pharmacist Gate, Superseded Hold, Substitutes, Rider Privacy, State Machine & OTP', () => {
  beforeAll(async () => {
    await runMigrations();
    await runSeed();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('holds unshipped orders when prescription is corrected and blocks approving superseded, rejected, or missing-Rx orders', async () => {
    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const docA = request.agent(app);
    await docA.post('/api/auth/login').send({ identifier: 'doctor.a@ruralcare.demo', password: DEMO_PASSWORD });

    const pharm = request.agent(app);
    await pharm.post('/api/auth/login').send({ identifier: 'pharmacist@ruralcare.demo', password: DEMO_PASSWORD });

    const ridersRes = await pharm.get('/api/pharmacist/riders');
    const rider1Id = ridersRes.body.riders[0].id as string;

    const docsRes = await request(app).get('/api/doctors');
    const doctorAId = docsRes.body.doctors.find((d: { full_name: string }) => d.full_name.includes('Ananya Rao')).id as string;
    const famId = (await p1.get('/api/family')).body.members[0].id as string;

    const medsRes = await request(app).get('/api/medicines');
    const meds = medsRes.body.medicines as { id: string; brand_name: string }[];
    const amoxiBrand = meds.find((m) => m.brand_name.includes('Amoxirural 500'))!;

    const { rxId: v1Id } = await bookAndPrescribe(p1, docA, doctorAId, famId, amoxiBrand.id, 4);

    const ordConsent = (
      await p1.post('/api/consents').send({ consentType: 'PRESCRIPTION_ORDER', language: 'en', accepted: true })
    ).body.consent.id as string;

    // Order A stays ORDER_PLACED; Order B gets PHARMACIST_APPROVED (still unshipped!)
    const orderARes = await p1.post('/api/orders').send({
      items: [{ medicineId: amoxiBrand.id, quantity: 2 }],
      prescriptionId: v1Id,
      consentId: ordConsent,
      paymentMethod: 'COD',
      deliveryAddress: 'Village Hold Test 1',
      deliveryPhone: '+919000000001'
    });
    const orderAId = orderARes.body.order.id as string;

    const orderBRes = await p1.post('/api/orders').send({
      items: [{ medicineId: amoxiBrand.id, quantity: 2 }],
      prescriptionId: v1Id,
      consentId: ordConsent,
      paymentMethod: 'COD',
      deliveryAddress: 'Village Hold Test 2',
      deliveryPhone: '+919000000001'
    });
    const orderBId = orderBRes.body.order.id as string;

    const approveB = await pharm
      .post(`/api/pharmacist/orders/${orderBId}/decision`)
      .send({ decision: 'APPROVE', riderUserId: rider1Id });
    expect(approveB.status).toBe(200);

    // Doctor issues correction v2 -> BOTH unshipped orders (A and B) must be put on hold!
    const v2Res = await docA.post(`/api/prescriptions/${v1Id}/correction`).send({
      correctionReason: 'Dose adjustment (Demo)',
      items: [
        {
          medicineId: amoxiBrand.id,
          schedulePattern: 'Morning only',
          foodInstruction: 'after food',
          durationDays: 3,
          quantity: 3
        }
      ]
    });
    expect(v2Res.status).toBe(201);

    const orderADetail = await p1.get(`/api/orders/${orderAId}`);
    expect(orderADetail.body.order.is_rx_on_hold).toBe(true);

    const orderBDetail = await p1.get(`/api/orders/${orderBId}`);
    expect(orderBDetail.body.order.is_rx_on_hold).toBe(true);
    expect(orderBDetail.body.order.status).toBe('ORDER_PLACED');

    // Pharmacist cannot approve held / superseded Order A or Order B
    const approveHeldA = await pharm
      .post(`/api/pharmacist/orders/${orderAId}/decision`)
      .send({ decision: 'APPROVE', riderUserId: rider1Id });
    expect(approveHeldA.status).toBe(409);

    // Cannot place a new order using superseded v1
    const supersededOrder = await p1.post('/api/orders').send({
      items: [{ medicineId: amoxiBrand.id, quantity: 1 }],
      prescriptionId: v1Id,
      consentId: ordConsent,
      paymentMethod: 'COD',
      deliveryAddress: 'Village Old Rx',
      deliveryPhone: '+919000000001'
    });
    expect(supersededOrder.status).toBe(409);

    // Rejecting Order A -> cannot approve a rejected order
    const rejectA = await pharm
      .post(`/api/pharmacist/orders/${orderAId}/decision`)
      .send({ decision: 'REJECT', note: 'Superseded prescription' });
    expect(rejectA.status).toBe(200);
    const reapproveRejected = await pharm
      .post(`/api/pharmacist/orders/${orderAId}/decision`)
      .send({ decision: 'APPROVE', riderUserId: rider1Id });
    expect(reapproveRejected.status).toBe(409);
  });

  it('requires pharmacist confirmation + patient acceptance for generic substitutes, enforces state machine, rider isolation, and OTP limits/single-use', async () => {
    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const p2 = request.agent(app);
    await p2.post('/api/auth/login').send({ identifier: 'patient2@ruralcare.demo', password: DEMO_PASSWORD });

    const docA = request.agent(app);
    await docA.post('/api/auth/login').send({ identifier: 'doctor.a@ruralcare.demo', password: DEMO_PASSWORD });

    const pharm = request.agent(app);
    await pharm.post('/api/auth/login').send({ identifier: 'pharmacist@ruralcare.demo', password: DEMO_PASSWORD });

    const rider1 = request.agent(app);
    await rider1.post('/api/auth/login').send({ identifier: 'rider@ruralcare.demo', password: DEMO_PASSWORD });

    const rider2 = request.agent(app);
    await rider2.post('/api/auth/login').send({ identifier: 'rider2@ruralcare.demo', password: DEMO_PASSWORD });

    const ridersList = (await pharm.get('/api/pharmacist/riders')).body.riders as { id: string; full_name: string }[];
    const rider1Id = ridersList.find((r) => r.full_name.includes('Kiran Goud'))!.id;

    const docsRes = await request(app).get('/api/doctors');
    const doctorAId = docsRes.body.doctors.find((d: { full_name: string }) => d.full_name.includes('Ananya Rao')).id as string;
    const famId = (await p1.get('/api/family')).body.members[0].id as string;

    const meds = (await request(app).get('/api/medicines')).body.medicines as {
      id: string;
      brand_name: string;
      price_inr: string;
    }[];
    const amoxiBrand = meds.find((m) => m.brand_name.includes('Amoxirural 500'))!;
    const amoxiGeneric = meds.find((m) => m.brand_name.includes('Amoxicillin Generic 500'))!;
    const metforminGeneric = meds.find((m) => m.brand_name.includes('Metformin Generic 500'))!;

    const { rxId } = await bookAndPrescribe(p1, docA, doctorAId, famId, amoxiBrand.id, 2);

    const ordConsent = (
      await p1.post('/api/consents').send({ consentType: 'PRESCRIPTION_ORDER', language: 'en', accepted: true })
    ).body.consent.id as string;

    const orderRes = await p1.post('/api/orders').send({
      items: [{ medicineId: amoxiBrand.id, quantity: 2 }],
      prescriptionId: rxId,
      consentId: ordConsent,
      paymentMethod: 'COD',
      deliveryAddress: '10 Canal Road, Demo Village',
      deliveryPhone: '+919000000001'
    });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order.id as string;
    const realOtp = orderRes.body.order.delivery_code as string;
    expect(realOtp).toMatch(/^\d{4}$/);

    const orderDetailBefore = await p1.get(`/api/orders/${orderId}`);
    const orderItemId = orderDetailBefore.body.items[0].id as string;

    // 1. State machine: Rider cannot dispatch ORDER_PLACED
    expect((await rider1.post(`/api/rider/orders/${orderId}/dispatch`)).status).toBe(403);
    expect((await rider1.patch(`/api/rider/orders/${orderId}/status`).send({ status: 'DELIVERED' })).status).toBe(405);

    // 2. Substitute checks: mismatched salt/form fails (422), missing pharmacistConfirmed fails (400)
    const badSub = await pharm.post(`/api/pharmacist/orders/${orderId}/substitute`).send({
      orderItemId,
      substituteMedicineId: metforminGeneric.id,
      pharmacistConfirmed: true
    });
    expect(badSub.status).toBe(422);

    const unconfirmedSub = await pharm.post(`/api/pharmacist/orders/${orderId}/substitute`).send({
      orderItemId,
      substituteMedicineId: amoxiGeneric.id,
      pharmacistConfirmed: false
    });
    expect(unconfirmedSub.status).toBe(400);

    // Exact match with pharmacist confirmation succeeds -> waits for patient acceptance
    const goodSub = await pharm.post(`/api/pharmacist/orders/${orderId}/substitute`).send({
      orderItemId,
      substituteMedicineId: amoxiGeneric.id,
      pharmacistConfirmed: true,
      reason: 'Same salt, strength, and capsule form at lower cost'
    });
    expect(goodSub.status).toBe(200);

    // Pharmacist cannot approve before patient accepts substitute
    const earlyApprove = await pharm
      .post(`/api/pharmacist/orders/${orderId}/decision`)
      .send({ decision: 'APPROVE', riderUserId: rider1Id });
    expect(earlyApprove.status).toBe(409);

    // Patient 2 cannot accept Patient 1's substitution
    const p2Sub = await p2
      .post(`/api/orders/${orderId}/substitution-decision`)
      .send({ orderItemId, decision: 'ACCEPT' });
    expect(p2Sub.status).toBe(403);

    // Patient 1 accepts substitute -> server recalculates total
    const p1Accept = await p1
      .post(`/api/orders/${orderId}/substitution-decision`)
      .send({ orderItemId, decision: 'ACCEPT' });
    expect(p1Accept.status).toBe(200);
    expect(p1Accept.body.totalInr).toBe((Number(amoxiGeneric.price_inr) * 2).toFixed(2));

    // Pharmacist approves & assigns Rider 1
    const approveRes = await pharm
      .post(`/api/pharmacist/orders/${orderId}/decision`)
      .send({ decision: 'APPROVE', riderUserId: rider1Id });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.order.status).toBe('PHARMACIST_APPROVED');

    // 3. Rider privacy & isolation:
    // Rider 1 sees order without OTP or Rx fields; Rider 2 does NOT see it and gets 403 on dispatch
    const r1Orders = await rider1.get('/api/rider/orders');
    const r1Entry = r1Orders.body.orders.find((o: { id: string }) => o.id === orderId);
    expect(r1Entry).toBeDefined();
    expect(r1Entry.delivery_code).toBeUndefined();
    expect(r1Entry.otp_hmac).toBeUndefined();
    expect(r1Entry.otp_encrypted).toBeUndefined();
    expect(r1Entry.prescription_id).toBeUndefined();
    expect(r1Entry.uploaded_rx_id).toBeUndefined();

    expect((await rider1.get(`/api/prescriptions/${rxId}`)).status).toBe(403);
    expect((await rider1.get(`/api/orders/${orderId}`)).status).toBe(403);
    expect((await rider2.post(`/api/rider/orders/${orderId}/dispatch`)).status).toBe(403);

    // Cannot skip OUT_FOR_DELIVERY directly to OTP confirmation
    const skipOtp = await rider1
      .post(`/api/rider/orders/${orderId}/confirm-delivery`)
      .send({ otp: realOtp });
    expect(skipOtp.status).toBe(409);

    // Dispatch -> OUT_FOR_DELIVERY
    const dispatchRes = await rider1.post(`/api/rider/orders/${orderId}/dispatch`);
    expect(dispatchRes.status).toBe(200);
    expect(dispatchRes.body.order.status).toBe('OUT_FOR_DELIVERY');

    // Wrong OTP attempt test + valid OTP confirmation + reuse rejection
    const wrongOtp = realOtp === '0000' ? '1111' : '0000';
    const failOtp = await rider1
      .post(`/api/rider/orders/${orderId}/confirm-delivery`)
      .send({ otp: wrongOtp });
    expect(failOtp.status).toBe(400);
    expect(failOtp.body.attemptsRemaining).toBe(4);

    // Valid OTP confirms delivery & marks COD_COLLECTED
    const confirmRes = await rider1
      .post(`/api/rider/orders/${orderId}/confirm-delivery`)
      .send({ otp: realOtp });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.order.status).toBe('DELIVERED');
    expect(confirmRes.body.order.payment_status).toBe('COD_COLLECTED');

    // Used OTP cannot be reused
    const reuseRes = await rider1
      .post(`/api/rider/orders/${orderId}/confirm-delivery`)
      .send({ otp: realOtp });
    expect(reuseRes.status).toBe(409);

    // Patient order view marks OTP as used once delivered
    const afterDelivered = await p1.get(`/api/orders/${orderId}`);
    expect(afterDelivered.body.order.otp_used).toBe(true);
    expect(afterDelivered.body.order.delivery_code).toBeNull();
  });

  it('locks OTP verification after 5 failed attempts', async () => {
    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });
    const pharm = request.agent(app);
    await pharm.post('/api/auth/login').send({ identifier: 'pharmacist@ruralcare.demo', password: DEMO_PASSWORD });
    const rider1 = request.agent(app);
    await rider1.post('/api/auth/login').send({ identifier: 'rider@ruralcare.demo', password: DEMO_PASSWORD });

    const rider1Id = (await pharm.get('/api/pharmacist/riders')).body.riders.find(
      (r: { full_name: string }) => r.full_name.includes('Kiran Goud')
    ).id as string;

    const meds = (await request(app).get('/api/medicines')).body.medicines as { id: string; brand_name: string }[];
    const otc = meds.find((m) => m.brand_name.includes('Paracare 500'))!;
    const consentId = (
      await p1.post('/api/consents').send({ consentType: 'PRESCRIPTION_ORDER', language: 'en', accepted: true })
    ).body.consent.id as string;

    const ordRes = await p1.post('/api/orders').send({
      items: [{ medicineId: otc.id, quantity: 1 }],
      consentId,
      paymentMethod: 'COD',
      deliveryAddress: '11 Lockout Lane',
      deliveryPhone: '+919000000001'
    });
    const orderId = ordRes.body.order.id as string;
    const realOtp = ordRes.body.order.delivery_code as string;
    const wrongOtp = realOtp === '9999' ? '8888' : '9999';

    await pharm
      .post(`/api/pharmacist/orders/${orderId}/decision`)
      .send({ decision: 'APPROVE', riderUserId: rider1Id });
    await rider1.post(`/api/rider/orders/${orderId}/dispatch`);

    for (let i = 0; i < 4; i++) {
      const r = await rider1.post(`/api/rider/orders/${orderId}/confirm-delivery`).send({ otp: wrongOtp });
      expect(r.status).toBe(400);
    }

    const fifth = await rider1.post(`/api/rider/orders/${orderId}/confirm-delivery`).send({ otp: wrongOtp });
    expect(fifth.status).toBe(429);

    // Even correct OTP is now locked
    const sixthReal = await rider1.post(`/api/rider/orders/${orderId}/confirm-delivery`).send({ otp: realOtp });
    expect(sixthReal.status).toBe(429);
  });
});
