import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { runMigrations } from '../db/migrate.js';
import { pool } from '../db/pool.js';
import { DEMO_PASSWORD, runSeed } from '../db/seed.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = createApp();

describe('Phase 6 Security Audit: Headers, CORS, Rate Limiting, Secrets Hygiene & Bundle Safety', () => {
  beforeAll(async () => {
    await runMigrations();
    await runSeed();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('sets Helmet security headers, hides X-Powered-By, and blocks untrusted CORS origins', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();

    // Unauthorized external origin rejected by CORS middleware cleanly with 403
    const badCors = await request(app)
      .get('/api/doctors')
      .set('Origin', 'https://evil-untrusted.example');
    expect(badCors.status).toBe(403);
    expect(badCors.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('attaches rate-limit headers on authentication endpoints and supports configured demo login', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'patient@ruralcare.demo', password: DEMO_PASSWORD });

    expect(loginRes.status).toBe(200);
    expect(loginRes.headers['ratelimit-limit']).toBeDefined();
    expect(loginRes.headers['set-cookie']?.[0]).toMatch(/HttpOnly/i);
    expect(loginRes.headers['set-cookie']?.[0]).toMatch(/SameSite=Lax/i);
  });

  it('does not leak demo passwords or backend secrets into the built client bundle', () => {
    const clientAssetsDir = path.resolve(__dirname, '../../../client/dist/assets');
    if (!fs.existsSync(clientAssetsDir)) {
      return;
    }
    const jsFiles = fs.readdirSync(clientAssetsDir).filter((f) => f.endsWith('.js'));
    expect(jsFiles.length).toBeGreaterThan(0);
    for (const file of jsFiles) {
      const content = fs.readFileSync(path.join(clientAssetsDir, file), 'utf8');
      expect(content).not.toContain(DEMO_PASSWORD);
      expect(content).not.toContain('DATABASE_URL');
      expect(content).not.toContain('OTP_ENCRYPTION_KEY');
    }
  });
});
