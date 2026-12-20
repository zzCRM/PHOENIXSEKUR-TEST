import { randomBytes, randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';

export async function issueChallenge({
  companyId,
  userId,
  agentId,
  siteId,
  postId,
  vacationId,
  operation,
  policyVersion,
  ttlSeconds = 300,
}) {
  const challenge = await prisma.proofChallenge.create({
    data: {
      id: randomUUID(),
      companyId,
      userId,
      agentId,
      siteId,
      postId: postId || null,
      vacationId: vacationId || null,
      operation,
      policyVersion: policyVersion || 'default',
      nonce: randomBytes(16).toString('hex'),
      expiresAt: new Date(Date.now() + ttlSeconds * 1000),
    },
  });
  return {
    challenge_id: challenge.id,
    nonce: challenge.nonce,
    expires_at: challenge.expiresAt.toISOString(),
    policy_version: challenge.policyVersion,
    operation: challenge.operation,
  };
}

export async function consumeChallenge(tx, {
  challengeId,
  nonce,
  companyId,
  userId,
  agentId,
  siteId,
  postId,
  operation,
  policyVersion,
}) {
  if (!challengeId || !nonce) {
    return { ok: false, code: 'challenge_requis', reason: 'Un challenge serveur est requis avant la collecte des preuves.' };
  }
  const challenge = await tx.proofChallenge.findUnique({ where: { id: String(challengeId) } });
  if (!challenge || challenge.companyId !== companyId) {
    return { ok: false, code: 'challenge_invalide', reason: 'Challenge introuvable.' };
  }
  if (challenge.userId !== userId || challenge.agentId !== agentId) {
    return { ok: false, code: 'challenge_invalide', reason: 'Challenge associé à un autre agent.' };
  }
  if (challenge.siteId !== siteId || challenge.operation !== operation) {
    return { ok: false, code: 'challenge_invalide', reason: 'Challenge associé à une autre opération ou un autre site.' };
  }
  if (challenge.postId && postId && challenge.postId !== postId) {
    return { ok: false, code: 'challenge_invalide', reason: 'Challenge associé à un autre poste.' };
  }
  if (policyVersion && challenge.policyVersion !== policyVersion) {
    return { ok: false, code: 'challenge_invalide', reason: 'La politique a changé depuis l’émission du challenge.' };
  }
  if (challenge.nonce !== nonce) {
    return { ok: false, code: 'challenge_invalide', reason: 'Nonce de challenge incorrect.' };
  }
  if (challenge.expiresAt < new Date()) {
    return { ok: false, code: 'challenge_expire', reason: 'Challenge expiré.' };
  }
  if (challenge.consumedAt) {
    return { ok: false, code: 'challenge_rejoue', reason: 'Challenge déjà consommé.' };
  }
  const updated = await tx.proofChallenge.updateMany({
    where: { id: challenge.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  if (updated.count !== 1) {
    return { ok: false, code: 'challenge_rejoue', reason: 'Challenge déjà consommé.' };
  }
  return { ok: true, challenge };
}
