import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { pool } from '../db/pool.js';
import { DEMO_PASSWORD, runSeed } from '../db/seed.js';

const app = createApp();

describe('Phase 1 API: Auth, RBAC, Family, Consents & Admin Doctor Verification', () => {
  beforeAll(async () => {
    await runMigrations();
    await runSeed();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('health endpoint connects to PostgreSQL', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.database).toBe('connected');
  });

  it('public register creates a patient only (ignores any role tampering) and hashes password', async () => {
    const uniqueSuffix = Date.now().toString().slice(-6);
    const phone = `+919899${uniqueSuffix}`;
    const res = await request(app).post('/api/auth/register').send({
      fullName: 'Test Rural Patient (Demo)',
      phone,
      email: `test_${uniqueSuffix}@ruralcare.demo`,
      password: 'StrongPassword123',
      role: 'admin',
      ageYears: 29,
      sex: 'female',
      preferredLanguage: 'te',
      acceptPrivacyConsent: true
    });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('patient');
    expect(res.body.user.password_hash).toBeUndefined();
  });

  it('enforces RBAC: patient cannot access admin verification or another patient family profile', async () => {
    const p1Agent = request.agent(app);
    const loginP1 = await p1Agent
      .post('/api/auth/login')
      .send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });
    expect(loginP1.status).toBe(200);

    const adminAttempt = await p1Agent.get('/api/admin/doctors');
    expect(adminAttempt.status).toBe(403);

    const p2Agent = request.agent(app);
    await p2Agent
      .post('/api/auth/login')
      .send({ identifier: 'patient2@ruralcare.demo', password: DEMO_PASSWORD });

    const p1Family = await p1Agent.get('/api/family');
    expect(p1Family.status).toBe(200);
    const p1MemberId = p1Family.body.members[0].id as string;

    const idorAttempt = await p2Agent
      .patch(`/api/family/${p1MemberId}`)
      .send({ fullName: 'Tampered Name' });
    expect(idorAttempt.status).toBe(403);
  });

  it('admin can verify pending doctor and verified doctor appears in GET /api/doctors', async () => {
    const adminAgent = request.agent(app);
    const loginAdmin = await adminAgent
      .post('/api/auth/login')
      .send({ identifier: 'admin@ruralcare.demo', password: DEMO_PASSWORD });
    expect(loginAdmin.status).toBe(200);

    const adminDocs = await adminAgent.get('/api/admin/doctors');
    expect(adminDocs.status).toBe(200);
    const pendingDoc = adminDocs.body.doctors.find(
      (d: { email: string }) => d.email === 'doctor.c@ruralcare.demo'
    );
    expect(pendingDoc).toBeDefined();

    // Ensure pending first
    await adminAgent
      .patch(`/api/admin/doctors/${pendingDoc.id}/verify`)
      .send({ verificationStatus: 'PENDING' });

    const beforeVerifyPublic = await request(app).get('/api/doctors');
    expect(
      beforeVerifyPublic.body.doctors.some((d: { id: string }) => d.id === pendingDoc.id)
    ).toBe(false);

    const verifyRes = await adminAgent
      .patch(`/api/admin/doctors/${pendingDoc.id}/verify`)
      .send({ verificationStatus: 'VERIFIED', registrationNumber: 'DEMO-KMC-60931' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.doctorProfile.verification_status).toBe('VERIFIED');

    const afterVerifyPublic = await request(app).get('/api/doctors');
    expect(
      afterVerifyPublic.body.doctors.some((d: { id: string }) => d.id === pendingDoc.id)
    ).toBe(true);

    // Restore pending status so seeded demo state stays ready for manual testing
    await adminAgent
      .patch(`/api/admin/doctors/${pendingDoc.id}/verify`)
      .send({ verificationStatus: 'PENDING' });
  });

  it('supports patient language persistence, consent recording, and family CRUD (protecting self profile)', async () => {
    const patientAgent = request.agent(app);
    await patientAgent
      .post('/api/auth/login')
      .send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const langRes = await patientAgent.patch('/api/auth/language').send({ language: 'hi' });
    expect(langRes.status).toBe(200);
    expect(langRes.body.preferredLanguage).toBe('hi');

    await patientAgent.patch('/api/auth/language').send({ language: 'te' });

    const consentRes = await patientAgent
      .post('/api/consents')
      .send({ consentType: 'DATA_PRIVACY', language: 'te', accepted: true });
    expect(consentRes.status).toBe(201);
    expect(consentRes.body.consent.accepted).toBe(true);

    const famCreate = await patientAgent.post('/api/family').send({
      fullName: 'Temporary Member (Demo)',
      relation: 'other',
      ageYears: 52,
      sex: 'female',
      preferredLanguage: 'te',
      allergiesNotes: 'None'
    });
    expect(famCreate.status).toBe(201);
    const createdId = famCreate.body.member.id as string;

    const famUpdate = await patientAgent
      .patch(`/api/family/${createdId}`)
      .send({ ageYears: 53, allergiesNotes: 'Mild pollen allergy' });
    expect(famUpdate.status).toBe(200);
    expect(famUpdate.body.member.age_years).toBe(53);

    const famDelete = await patientAgent.delete(`/api/family/${createdId}`);
    expect(famDelete.status).toBe(200);

    const allFam = await patientAgent.get('/api/family');
    const selfProfile = allFam.body.members.find((m: { relation: string }) => m.relation === 'self');
    const deleteSelf = await patientAgent.delete(`/api/family/${selfProfile.id}`);
    expect(deleteSelf.status).toBe(400);
  });
});
