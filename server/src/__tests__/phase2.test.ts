import http from 'http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { WebSocket } from 'ws';
import { createApp } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { pool } from '../db/pool.js';
import { DEMO_PASSWORD, runSeed } from '../db/seed.js';
import { attachWebSocketSignaling } from '../services/wsSignaling.js';

const app = createApp();
let server: http.Server;
let wsBaseUrl: string;

function extractSessionCookie(setCookieHeader: string | string[] | undefined): string {
  if (!setCookieHeader) return '';
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const raw of list) {
    if (raw.startsWith('rc_session=')) {
      return raw.split(';')[0];
    }
  }
  return '';
}

function connectWs(cookie: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBaseUrl}/ws`, {
      headers: cookie ? { Cookie: cookie } : undefined
    });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function nextWsMessage(ws: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS timeout')), 4000);
    ws.once('message', (data) => {
      clearTimeout(timer);
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
  });
}

describe('Phase 2 API & WebRTC Signaling: Emergency Gate, Booking, Consultation RBAC', () => {
  beforeAll(async () => {
    await runMigrations();
    await runSeed();

    server = http.createServer(app);
    attachWebSocketSignaling(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (typeof addr === 'object' && addr) {
      wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });

  it('enforces emergency screening on the server and blocks Call 108 triggers', async () => {
    const p1 = request.agent(app);
    await p1
      .post('/api/auth/login')
      .send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    const docsRes = await request(app).get('/api/doctors');
    const verifiedDocId = docsRes.body.doctors[0].id as string;

    const famRes = await p1.get('/api/family');
    const famId = famRes.body.members[0].id as string;

    const consentRes = await p1
      .post('/api/consents')
      .send({ consentType: 'TELEMEDICINE_CONSULT', language: 'en', accepted: true });
    const consentId = consentRes.body.consent.id as string;

    // 1. Booking without screeningId fails
    const noScreen = await p1.post('/api/consultations').send({
      doctorUserId: verifiedDocId,
      familyMemberId: famId,
      callMode: 'AUDIO_ONLY',
      consentId
    });
    expect(noScreen.status).toBe(400);

    // 2. Selecting emergency red flag stops flow and provides no screeningId
    const redFlagRes = await p1.post('/api/safety/emergency-check').send({
      redFlags: ['chest_pain'],
      confirmedNoEmergency: false
    });
    expect(redFlagRes.status).toBe(200);
    expect(redFlagRes.body.passed).toBe(false);
    expect(redFlagRes.body.emergencyAction).toBe('CALL_108');
    expect(redFlagRes.body.screeningId).toBeNull();

    // 3. Cannot pass unconfirmed screening
    const unconfirmedRes = await p1.post('/api/safety/emergency-check').send({
      redFlags: [],
      confirmedNoEmergency: false
    });
    expect(unconfirmedRes.status).toBe(400);

    // 4. Unverified doctor cannot be booked even with valid screening
    const admin = request.agent(app);
    await admin
      .post('/api/auth/login')
      .send({ identifier: 'admin@ruralcare.demo', password: DEMO_PASSWORD });
    const adminDocs = await admin.get('/api/admin/doctors');
    const pendingDoc = adminDocs.body.doctors.find(
      (d: { verification_status: string }) => d.verification_status === 'PENDING'
    );

    const passScreen = await p1.post('/api/safety/emergency-check').send({
      redFlags: [],
      confirmedNoEmergency: true
    });
    expect(passScreen.status).toBe(201);
    const screeningId = passScreen.body.screeningId as string;

    const pendingDocAttempt = await p1.post('/api/consultations').send({
      doctorUserId: pendingDoc.id,
      familyMemberId: famId,
      callMode: 'VIDEO',
      screeningId,
      consentId
    });
    expect(pendingDocAttempt.status).toBe(403);
  });

  it('allows patient + doctor into call room and blocks another patient via REST & WebSocket', async () => {
    const p1 = request.agent(app);
    const p1Login = await p1
      .post('/api/auth/login')
      .send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });
    const p1Cookie = extractSessionCookie(p1Login.headers['set-cookie']);

    const p2 = request.agent(app);
    const p2Login = await p2
      .post('/api/auth/login')
      .send({ identifier: 'patient2@ruralcare.demo', password: DEMO_PASSWORD });
    const p2Cookie = extractSessionCookie(p2Login.headers['set-cookie']);

    const doc = request.agent(app);
    const docLogin = await doc
      .post('/api/auth/login')
      .send({ identifier: 'doctor.a@ruralcare.demo', password: DEMO_PASSWORD });
    const docCookie = extractSessionCookie(docLogin.headers['set-cookie']);

    const docsRes = await request(app).get('/api/doctors');
    const doctorA = docsRes.body.doctors.find(
      (d: { full_name: string }) => d.full_name.includes('Ananya Rao')
    );

    const famRes = await p1.get('/api/family');
    const famId = famRes.body.members[0].id as string;

    const consentRes = await p1
      .post('/api/consents')
      .send({ consentType: 'TELEMEDICINE_CONSULT', language: 'te', accepted: true });

    const screenRes = await p1.post('/api/safety/emergency-check').send({
      redFlags: [],
      confirmedNoEmergency: true
    });
    const screeningId = screenRes.body.screeningId as string;

    const bookRes = await p1.post('/api/consultations').send({
      doctorUserId: doctorA.id,
      familyMemberId: famId,
      callMode: 'VIDEO',
      screeningId,
      consentId: consentRes.body.consent.id,
      intakeNote: 'Fever since yesterday (Demo note)'
    });
    expect(bookRes.status).toBe(201);
    const consultationId = bookRes.body.consultation.id as string;

    // Replay of same screeningId must be rejected
    const replayRes = await p1.post('/api/consultations').send({
      doctorUserId: doctorA.id,
      familyMemberId: famId,
      callMode: 'VIDEO',
      screeningId,
      consentId: consentRes.body.consent.id
    });
    expect(replayRes.status).toBe(422);

    // Patient 2 cannot read or mutate Patient 1's consultation
    const p2Get = await p2.get(`/api/consultations/${consultationId}`);
    expect(p2Get.status).toBe(403);

    const p2Patch = await p2
      .patch(`/api/consultations/${consultationId}/status`)
      .send({ callMode: 'AUDIO_ONLY' });
    expect(p2Patch.status).toBe(403);

    // Doctor sees consultation in assigned queue
    const docQueue = await doc.get('/api/consultations');
    expect(docQueue.status).toBe(200);
    expect(docQueue.body.consultations.some((c: { id: string }) => c.id === consultationId)).toBe(
      true
    );

    // WebSocket room signaling: Patient 1 + Doctor A allowed, Patient 2 blocked
    const wsP1 = await connectWs(p1Cookie);
    const wsDoc = await connectWs(docCookie);
    const wsP2 = await connectWs(p2Cookie);

    const p1JoinProm = nextWsMessage(wsP1);
    wsP1.send(JSON.stringify({ type: 'join', consultationId }));
    const p1Joined = await p1JoinProm;
    expect(p1Joined.type).toBe('joined');

    const p1PeerNotifyProm = nextWsMessage(wsP1);
    const docJoinProm = nextWsMessage(wsDoc);
    wsDoc.send(JSON.stringify({ type: 'join', consultationId }));
    const docJoined = await docJoinProm;
    const p1PeerNotify = await p1PeerNotifyProm;
    expect(docJoined.type).toBe('joined');
    expect(p1PeerNotify.type).toBe('peer-joined');

    // Patient 2 attempts to join Patient 1's room
    const p2ErrProm = nextWsMessage(wsP2);
    wsP2.send(JSON.stringify({ type: 'join', consultationId }));
    const p2Err = await p2ErrProm;
    expect(p2Err.type).toBe('error');
    expect(p2Err.code).toBe('FORBIDDEN');

    // Signaling message from Patient 1 reaches Doctor A cleanly
    const docSignalProm = nextWsMessage(wsDoc);
    wsP1.send(
      JSON.stringify({
        type: 'call-mode-change',
        consultationId,
        payload: { callMode: 'AUDIO_ONLY' }
      })
    );
    const docSignal = await docSignalProm;
    expect(docSignal.type).toBe('call-mode-change');

    wsP1.close();
    wsDoc.close();
    wsP2.close();
  });
});
