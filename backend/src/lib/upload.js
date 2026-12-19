import { mkdirSync, existsSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import multer from 'multer';
import { randomBytes } from 'crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = join(__dirname, '../../uploads');

if (!existsSync(UPLOAD_DIR)) {
  mkdirSync(UPLOAD_DIR, { recursive: true });
}

const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf', '.txt', '.csv']);

function companyFolder(req) {
  const companyId = String(req.user?.companyId || '').trim();
  if (!companyId || !/^[A-Za-z0-9._-]+$/.test(companyId)) return null;
  const dir = join(UPLOAD_DIR, companyId);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const dir = companyFolder(req);
    if (!dir) return cb(new Error('Société requise pour déposer un fichier'));
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = (extname(file.originalname) || '').toLowerCase();
    const safeExt = ALLOWED_EXT.has(ext) ? ext : '.bin';
    cb(null, `${Date.now()}-${randomBytes(8).toString('hex')}${safeExt}`);
  },
});

export const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
});

export { UPLOAD_DIR };
