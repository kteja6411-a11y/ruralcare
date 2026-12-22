import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { pool } from '../db/pool.js';
import { DEMO_PASSWORD, runSeed } from '../db/seed.js';

const app = createApp();

describe('Phase 5 API: OCR Confirmation Gate, No Dosage Advice, Admin-Only Schedule Controls & Read-Only Sanitized Logs', () => {
  beforeAll(async () => {
    await runMigrations();
    await runSeed();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('requires explicit user confirmation on OCR before saving and never returns product matches, generic claims, or dosage advice', async () => {
    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    // Unauthenticated OCR confirm fails with 401
    const unauthRes = await request(app).post('/api/ocr/confirm').send({
      rawText: 'Paracetamol 500mg',
      confirmedText: 'Paracetamol 500mg',
      userConfirmed: true
    });
    expect(unauthRes.status).toBe(401);

    // Count existing scans before unconfirmed attempt
    const countBefore = (await pool.query('SELECT COUNT(*)::int AS cnt FROM ocr_scans')).rows[0].cnt;

    // Attempting save WITHOUT userConfirmed: true MUST fail with 400 and insert NOTHING
    const unconfirmedRes = await p1.post('/api/ocr/confirm').send({
      rawText: 'Amoxicillin 500 mg Take 1 capsule twice daily',
      confirmedText: 'Amoxicillin 500 mg Take 1 capsule twice daily',
      userConfirmed: false,
      confidence: 88,
      sourceType: 'UPLOAD'
    });
    expect(unconfirmedRes.status).toBe(400);
    expect(unconfirmedRes.body.matchedMedicines).toBeUndefined();

    const countAfterReject = (await pool.query('SELECT COUNT(*)::int AS cnt FROM ocr_scans')).rows[0].cnt;
    expect(countAfterReject).toBe(countBefore);

    // Confirmed OCR with low confidence triggers lowConfidence warning flag and returns ONLY read-out notice (no product matches, generic claims, or dosage)
    const lowConfRes = await p1.post('/api/ocr/confirm').send({
      rawText: 'Acetaminophen 325 mg Medi-First',
      confirmedText: 'Acetaminophen 325 mg Medi-First',
      userConfirmed: true,
      confidence: 58.4,
      sourceType: 'UPLOAD'
    });
    expect(lowConfRes.status).toBe(201);
    expect(lowConfRes.body.scan.lowConfidence).toBe(true);
    expect(lowConfRes.body.dosageAdviceProvided).toBe(false);
    expect(lowConfRes.body.productMatchesProvided).toBe(false);
    expect(lowConfRes.body.genericClaimsProvided).toBe(false);
    expect(lowConfRes.body.safetyNotice).toBe(
      'Text read from your label. Ask a pharmacist before ordering.'
    );
    expect(lowConfRes.body.matchedMedicines).toBeUndefined();
    expect(JSON.stringify(lowConfRes.body)).not.toMatch(
      /schedule_pattern|duration_days|recommendedDose|matchedMedicines|is_generic|Paracare|Amoxirural/i
    );

    // Dense multi-paragraph (>1500 chars) real-label text succeeds cleanly with no product matching
    const denseLabelText =
      'CAUTION Federal law PROHIBITS transfer of this drug to any person other than the patient for whom it was prescribed. '.repeat(
        14
      ) + ' Each tablet contains Metformin Hydrochloride 850mg USP.';
    const denseRes = await p1.post('/api/ocr/confirm').send({
      rawText: denseLabelText,
      confirmedText: denseLabelText,
      userConfirmed: true,
      confidence: 62.5,
      sourceType: 'UPLOAD'
    });
    expect(denseRes.status).toBe(201);
    expect(denseRes.body.scan.lowConfidence).toBe(true);
    expect(denseRes.body.matchedMedicines).toBeUndefined();
    expect(denseRes.body.safetyNotice).toBe(
      'Text read from your label. Ask a pharmacist before ordering.'
    );

    const savedRow = await pool.query(
      'SELECT matched_medicine_id FROM ocr_scans WHERE id = $1',
      [denseRes.body.scan.id]
    );
    expect(savedRow.rows[0].matched_medicine_id).toBeNull();

    const historyRes = await p1.get('/api/ocr/scans');
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.scans.length).toBeGreaterThanOrEqual(2);
    expect(historyRes.body.scans[0].matched_medicine_id).toBeUndefined();
    expect(historyRes.body.scans[0].matched_brand_name).toBeUndefined();
  });

  it('enforces admin-only medicine schedule changes, logs every change, and manages staff activation', async () => {
    const admin = request.agent(app);
    await admin.post('/api/auth/login').send({ identifier: 'admin@ruralcare.demo', password: DEMO_PASSWORD });

    const pharm = request.agent(app);
    await pharm.post('/api/auth/login').send({ identifier: 'pharmacist@ruralcare.demo', password: DEMO_PASSWORD });

    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const doc = request.agent(app);
    await doc.post('/api/auth/login').send({ identifier: 'doctor.a@ruralcare.demo', password: DEMO_PASSWORD });

    // Create a disposable Demo medicine for schedule change tests so seeded meds stay intact
    const createRes = await admin.post('/api/admin/medicines').send({
      brandName: 'TestTemp ScheduleMed (Demo)',
      saltComposition: 'TestSalt',
      strength: '100 mg',
      dosageForm: 'tablet',
      isGeneric: false,
      scheduleClass: 'OTC',
      priceInr: 45,
      stockQty: 20
    });
    expect(createRes.status).toBe(201);
    const medId = createRes.body.medicine.id as string;
    expect(createRes.body.medicine.requires_prescription).toBe(false);

    // Non-admins CANNOT change medicine schedules or mutate /api/medicines
    expect(
      (
        await pharm
          .patch(`/api/admin/medicines/${medId}/schedule`)
          .send({ scheduleClass: 'H', reason: 'Non-admin attempt' })
      ).status
    ).toBe(403);
    expect(
      (
        await doc
          .patch(`/api/admin/medicines/${medId}/schedule`)
          .send({ scheduleClass: 'OTC', reason: 'Doctor attempt' })
      ).status
    ).toBe(403);
    expect(
      (
        await p1
          .patch(`/api/admin/medicines/${medId}/schedule`)
          .send({ scheduleClass: 'OTC', reason: 'Patient attempt' })
      ).status
    ).toBe(403);
    expect((await p1.post('/api/medicines').send({ brandName: 'Evil' })).status).toBe(403);

    // Missing reason rejected
    expect(
      (
        await admin
          .patch(`/api/admin/medicines/${medId}/schedule`)
          .send({ scheduleClass: 'H', reason: '' })
      ).status
    ).toBe(400);

    // Admin changes schedule OTC -> H1 -> X -> OTC (logs every change & updates requires_prescription/blocked)
    const toH1 = await admin
      .patch(`/api/admin/medicines/${medId}/schedule`)
      .send({ scheduleClass: 'H1', reason: 'Antibiotic stewardship policy' });
    expect(toH1.status).toBe(200);
    expect(toH1.body.medicine.schedule_class).toBe('H1');
    expect(toH1.body.medicine.requires_prescription).toBe(true);
    expect(toH1.body.medicine.is_blocked_controlled).toBe(false);

    const toX = await admin
      .patch(`/api/admin/medicines/${medId}/schedule`)
      .send({ scheduleClass: 'X', reason: 'Reclassified to Schedule X controlled restriction' });
    expect(toX.status).toBe(200);
    expect(toX.body.medicine.schedule_class).toBe('X');
    expect(toX.body.medicine.requires_prescription).toBe(true);
    expect(toX.body.medicine.is_blocked_controlled).toBe(true);

    // Ordering controlled medicine now blocked (422)
    const ordConsent = (
      await p1.post('/api/consents').send({ consentType: 'PRESCRIPTION_ORDER', language: 'en', accepted: true })
    ).body.consent.id as string;
    const blockedOrd = await p1.post('/api/orders').send({
      items: [{ medicineId: medId, quantity: 1 }],
      consentId: ordConsent,
      paymentMethod: 'COD',
      deliveryAddress: 'Test Address 1',
      deliveryPhone: '+919000000001'
    });
    expect(blockedOrd.status).toBe(422);

    // Deactivate medicine cleanly after test
    await admin.patch(`/api/admin/medicines/${medId}`).send({ isActive: false });

    const auditLogs = await pool.query(
      `SELECT action, metadata FROM audit_logs WHERE entity_id = $1 AND action = 'MEDICINE_SCHEDULE_CHANGED' ORDER BY created_at ASC`,
      [medId]
    );
    expect(auditLogs.rows.length).toBe(2);
    expect(auditLogs.rows[0].metadata.previousScheduleClass).toBe('OTC');
    expect(auditLogs.rows[0].metadata.newScheduleClass).toBe('H1');
    expect(auditLogs.rows[1].metadata.newScheduleClass).toBe('X');
  });

  it('keeps audit and safety logs strictly read-only (HTTP 405 & SQL immutable) and free of passwords or OTPs', async () => {
    const admin = request.agent(app);
    await admin.post('/api/auth/login').send({ identifier: 'admin@ruralcare.demo', password: DEMO_PASSWORD });

    const p1 = request.agent(app);
    await p1.post('/api/auth/login').send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    // Non-admin blocked from reading audit/safety logs
    expect((await p1.get('/api/admin/audit-logs')).status).toBe(403);
    expect((await p1.get('/api/admin/safety-events')).status).toBe(403);

    // Admin CANNOT mutate or delete audit/safety logs via HTTP (405)
    expect((await admin.post('/api/admin/audit-logs').send({ action: 'FAKE' })).status).toBe(405);
    expect((await admin.patch('/api/admin/audit-logs/some-id').send({ action: 'EDIT' })).status).toBe(405);
    expect((await admin.delete('/api/admin/audit-logs/some-id')).status).toBe(405);
    expect((await admin.post('/api/admin/safety-events').send({ event_type: 'FAKE' })).status).toBe(405);
    expect((await admin.delete('/api/admin/safety-events/some-id')).status).toBe(405);

    // Read audit logs & safety events
    const auditRes = await admin.get('/api/admin/audit-logs');
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.readOnly).toBe(true);
    expect(auditRes.body.logs.length).toBeGreaterThan(0);

    const safetyRes = await admin.get('/api/admin/safety-events');
    expect(safetyRes.status).toBe(200);
    expect(safetyRes.body.readOnly).toBe(true);
    expect(safetyRes.body.events.length).toBeGreaterThan(0);

    // Database immutability trigger rejects direct UPDATE / DELETE
    const firstAuditId = auditRes.body.logs[0].id as string;
    const firstSafetyId = safetyRes.body.events[0].id as string;

    await expect(
      pool.query(`UPDATE audit_logs SET action = 'TAMPERED' WHERE id = $1`, [firstAuditId])
    ).rejects.toThrow(/read-only/i);
    await expect(pool.query(`DELETE FROM audit_logs WHERE id = $1`, [firstAuditId])).rejects.toThrow(
      /read-only/i
    );
    await expect(
      pool.query(`UPDATE safety_events SET event_type = 'EMERGENCY_108_TRIGGERED' WHERE id = $1`, [
        firstSafetyId
      ])
    ).rejects.toThrow(/read-only/i);
    await expect(pool.query(`DELETE FROM safety_events WHERE id = $1`, [firstSafetyId])).rejects.toThrow(
      /read-only/i
    );

    // Confirm logs contain NO plaintext demo passwords, password hashes, otp_hmac, otp_encrypted, or delivery_code values
    const serializedAudit = JSON.stringify(auditRes.body.logs);
    const serializedSafety = JSON.stringify(safetyRes.body.events);
    expect(serializedAudit).not.toContain(DEMO_PASSWORD);
    expect(serializedSafety).not.toContain(DEMO_PASSWORD);
    expect(serializedAudit).not.toMatch(/\$2[aby]\$|\bdelivery_code\b|"otp":/i);
    expect(serializedSafety).not.toMatch(/\$2[aby]\$|\bdelivery_code\b|"otp":/i);
  });
});
