import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { attachUser } from './middleware/auth.js';
import { adminRouter } from './routes/admin.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { consentsRouter } from './routes/consents.routes.js';
import { consultationsRouter } from './routes/consultations.routes.js';
import { doctorsRouter } from './routes/doctors.routes.js';
import { familyRouter } from './routes/family.routes.js';
import { medicinesRouter } from './routes/medicines.routes.js';
import { ocrRouter } from './routes/ocr.routes.js';
import { ordersRouter } from './routes/orders.routes.js';
import { pharmacistRouter } from './routes/pharmacist.routes.js';
import { prescriptionsRouter } from './routes/prescriptions.routes.js';
import { riderRouter } from './routes/rider.routes.js';
import { safetyRouter } from './routes/safety.routes.js';
import { uploadsRouter } from './routes/uploads.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = env.CLIENT_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'script-src': ["'self'", "'wasm-unsafe-eval'"],
          'worker-src': ["'self'", 'blob:'],
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'", 'https:', 'wss:', 'ws:']
        }
      }
    })
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        const err = new Error('CORS origin not allowed') as Error & { status?: number };
        err.status = 403;
        callback(err);
      },
      credentials: true
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(attachUser);

  app.get('/api/health', async (_req, res, next) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', database: 'connected', phase: 6, mode: 'demo' });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/auth', authRouter);
  app.use('/api/consents', consentsRouter);
  app.use('/api/family', familyRouter);
  app.use('/api/doctors', doctorsRouter);
  app.use('/api/safety', safetyRouter);
  app.use('/api/consultations', consultationsRouter);
  app.use('/api/prescriptions', prescriptionsRouter);
  app.use('/api/medicines', medicinesRouter);
  app.use('/api/ocr', ocrRouter);
  app.use('/api/uploads', uploadsRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/pharmacist', pharmacistRouter);
  app.use('/api/rider', riderRouter);
  app.use('/api/admin', adminRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Serve built React SPA when present (production / unified Render web service)
  const clientDistDir = path.resolve(__dirname, '../../client/dist');
  const clientIndexHtml = path.join(clientDistDir, 'index.html');
  if (fs.existsSync(clientIndexHtml)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(clientIndexHtml);
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  app.use(
    (
      err: Error & { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('Unhandled server error:', err);
      res.status(err.status ?? 500).json({
        error: env.NODE_ENV === 'production' ? 'Internal server error' : err.message
      });
    }
  );

  return app;
}
