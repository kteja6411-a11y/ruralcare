import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Router } from 'express';
import multer from 'multer';
import { pool } from '../db/pool.js';
import { requireRole } from '../middleware/rbac.js';
import { recordAudit } from '../services/audit.js';
import { detectAllowedFileMagic } from '../services/safety.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PRIVATE_UPLOADS_DIR = path.resolve(__dirname, '../../private_uploads/prescriptions');
export const MAX_RX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'application/pdf']);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RX_UPLOAD_BYTES,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('Only JPG, PNG, or PDF files up to 5 MB are allowed'));
      return;
    }
    cb(null, true);
  }
});

export const uploadsRouter = Router();

uploadsRouter.post('/prescription', requireRole('patient'), (req, res, next) => {
  uploadMiddleware.single('rxFile')(req, res, async (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Uploaded prescription exceeds 5 MB limit' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    if (err) {
      res.status(400).json({ error: err.message });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Prescription file (rxFile) is required' });
      return;
    }

    const magic = detectAllowedFileMagic(req.file.buffer, req.file.mimetype);
    if (!magic) {
      res.status(400).json({
        error: 'File content does not match an allowed JPG, PNG, or PDF prescription file'
      });
      return;
    }

    try {
      fs.mkdirSync(PRIVATE_UPLOADS_DIR, { recursive: true });
      const storageFilename = `${crypto.randomUUID()}${magic.ext}`;
      const diskPath = path.join(PRIVATE_UPLOADS_DIR, storageFilename);
      fs.writeFileSync(diskPath, req.file.buffer, { mode: 0o600 });

      const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');

      const inserted = await pool.query<{
        id: string;
        original_filename: string;
        mime_type: string;
        size_bytes: number;
        created_at: Date;
      }>(
        `INSERT INTO uploaded_prescriptions (
           patient_user_id, storage_filename, original_filename, mime_type, size_bytes, sha256
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, original_filename, mime_type, size_bytes, created_at`,
        [
          req.user!.id,
          storageFilename,
          path.basename(req.file.originalname).slice(0, 120) || `rx${magic.ext}`,
          magic.mimeType,
          req.file.size,
          sha256
        ]
      );

      await recordAudit({
        actorUserId: req.user!.id,
        actorRole: 'patient',
        action: 'PRESCRIPTION_FILE_UPLOADED',
        entityType: 'uploaded_prescription',
        entityId: inserted.rows[0].id,
        metadata: { mimeType: magic.mimeType, sizeBytes: req.file.size }
      });

      res.status(201).json({ uploadedRx: inserted.rows[0] });
    } catch (saveErr) {
      next(saveErr);
    }
  });
});
