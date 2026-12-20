import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { UPLOAD_DIR } from './upload.js';

const MAX_BYTES = 5 * 1024 * 1024;

function sniffMime(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function inspectPhotoFile(storedFile) {
  if (!storedFile) return { ok: false, code: 'preuve_photo_non_verifiable', reason: 'Photo obligatoire non vérifiable côté serveur.' };
  const path = join(UPLOAD_DIR, storedFile.storageKey);
  if (!existsSync(path)) return { ok: false, code: 'preuve_photo_non_verifiable', reason: 'Fichier photo introuvable.' };
  const buffer = readFileSync(path);
  if (buffer.length > MAX_BYTES) return { ok: false, code: 'preuve_photo_trop_lourde', reason: 'Photo trop volumineuse.' };
  const mime = sniffMime(buffer);
  if (!mime) return { ok: false, code: 'preuve_photo_non_conforme', reason: 'Le fichier n’est pas une image JPEG, PNG ou WEBP.' };
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  return { ok: true, mime, sizeBytes: buffer.length, sha256 };
}
