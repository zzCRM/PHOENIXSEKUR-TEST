import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';

export function hashQrToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export async function issueQrCredential({ companyId, siteId, postId, kind, createdBy, ttlSeconds }) {
  const token = randomBytes(18).toString('hex');
  const row = await prisma.siteQrCredential.create({
    data: {
      id: randomUUID(),
      companyId,
      siteId,
      postId: postId || null,
      kind: kind === 'dynamic' ? 'dynamic' : 'static',
      tokenHash: hashQrToken(token),
      status: 'active',
      expiresAt: kind === 'dynamic' ? new Date(Date.now() + (ttlSeconds || 120) * 1000) : null,
      createdBy,
    },
  });
  return { id: row.id, kind: row.kind, token, expires_at: row.expiresAt, status: row.status };
}

export async function revokeQrCredential(companyId, id) {
  const row = await prisma.siteQrCredential.findUnique({ where: { id } });
  if (!row || row.companyId !== companyId) return null;
  return prisma.siteQrCredential.update({
    where: { id },
    data: { status: 'revoked', revokedAt: new Date() },
  });
}

export async function deactivateQrCredential(companyId, id) {
  const row = await prisma.siteQrCredential.findUnique({ where: { id } });
  if (!row || row.companyId !== companyId) return null;
  return prisma.siteQrCredential.update({
    where: { id },
    data: { status: 'inactive' },
  });
}

export async function verifyQrProof({ companyId, siteId, postId, token }) {
  if (!token) return { ok: false, code: 'preuve_qr_absente', reason: 'QR obligatoire absent.' };
  const row = await prisma.siteQrCredential.findFirst({
    where: { companyId, tokenHash: hashQrToken(token) },
  });
  if (!row) return { ok: false, code: 'preuve_qr_invalide', reason: 'QR incorrect.' };
  if (row.siteId !== siteId) return { ok: false, code: 'preuve_qr_autre_site', reason: 'QR d’un autre site.' };
  if (row.postId && postId && row.postId !== postId) {
    return { ok: false, code: 'preuve_qr_autre_poste', reason: 'QR d’un autre poste.' };
  }
  if (row.status !== 'active') return { ok: false, code: 'preuve_qr_revoque', reason: 'QR révoqué.' };
  if (row.expiresAt && row.expiresAt < new Date()) return { ok: false, code: 'preuve_qr_expire', reason: 'QR expiré.' };
  return {
    ok: true,
    credential: row,
    assurance: row.kind === 'dynamic' ? 'dynamic_qr' : 'static_qr',
    note: row.kind === 'dynamic'
      ? 'Un QR dynamique peut être relayé pendant sa durée de validité.'
      : 'Un QR fixe peut être photographié et partagé.',
  };
}
