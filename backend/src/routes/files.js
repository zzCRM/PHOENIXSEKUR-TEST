import { Router } from 'express';
import { randomUUID } from 'crypto';
import { upload } from '../lib/upload.js';
import { requireAuth } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import {
  authorizeFileRead,
  diskPathFor,
  resolveStoredFile,
  sanitizeUploadPath,
  sendStoredFile,
} from '../lib/fileAccess.js';

const router = Router();

router.post('/upload', requireAuth, (req, res) => {
  upload.single('file')(req, res, async (err) => {
    try {
      if (err) return res.status(400).json({ error: err.message || 'Dépôt refusé' });
      if (!req.file) return res.status(400).json({ error: 'No file provided' });
      if (!req.user?.companyId) return res.status(403).json({ error: 'Société requise' });

      const storageKey = `${req.user.companyId}/${req.file.filename}`;
      await prisma.storedFile.create({
        data: {
          id: randomUUID(),
          companyId: req.user.companyId,
          storageKey,
          originalName: req.file.originalname || null,
          mime: req.file.mimetype || null,
          sizeBytes: req.file.size || null,
          uploadedById: req.user.sub || null,
          ownerStatus: 'owned',
        },
      });
      const file_url = `/uploads/${storageKey}`;
      res.json({ file_url, url: file_url });
    } catch (error) {
      res.status(500).json({ error: 'Enregistrement du fichier impossible' });
    }
  });
});

export async function serveUpload(req, res) {
  const parsed = sanitizeUploadPath(req.path || req.url || '');
  if (!parsed) return res.status(400).json({ error: 'Chemin de fichier invalide' });
  const stored = await resolveStoredFile(parsed.storageKey);
  const decision = await authorizeFileRead(req.user, stored, stored.references);
  if (!decision.ok) return res.status(decision.status).json({ error: decision.error });
  return sendStoredFile(res, diskPathFor(parsed.storageKey), stored.mime);
}

export default router;
