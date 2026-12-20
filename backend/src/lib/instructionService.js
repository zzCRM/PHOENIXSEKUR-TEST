import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { resolveLinkedAgent } from './clockingService.js';
import { LogbookError } from './logbookService.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);

function activeNow(instruction, now = new Date()) {
  if (instruction.appliesAt && instruction.appliesAt > now) return false;
  if (instruction.expiresAt && instruction.expiresAt <= now) return false;
  return true;
}

export async function createInstruction(user, body = {}) {
  if (!STAFF.has(user.role)) throw new LogbookError('consigne_interdite', 'Création réservée aux responsables.', 403);
  if (!body.title || !body.body) throw new LogbookError('consigne_invalide', 'Titre et contenu requis.', 400);
  return prisma.$transaction(async (tx) => {
    const instruction = await tx.instruction.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        siteId: body.site_id || null,
        postId: body.post_id || null,
        kind: body.kind || 'permanente',
        urgent: body.urgent === true,
        ackRequired: body.ack_required === true,
        appliesAt: body.applies_at ? new Date(body.applies_at) : null,
        expiresAt: body.expires_at ? new Date(body.expires_at) : null,
        currentVersion: 1,
      },
    });
    const version = await tx.instructionVersion.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        instructionId: instruction.id,
        version: 1,
        title: String(body.title),
        body: String(body.body),
        createdBy: user.sub,
      },
    });
    await writeAuditEvent(tx, {
      companyId: user.companyId,
      actorId: user.sub,
      action: 'instruction_create',
      targetType: 'Instruction',
      targetId: instruction.id,
    });
    return { ...instruction, version };
  });
}

export async function publishInstructionVersion(user, instructionId, body = {}) {
  if (!STAFF.has(user.role)) throw new LogbookError('consigne_interdite', 'Version réservée aux responsables.', 403);
  return prisma.$transaction(async (tx) => {
    const instruction = await tx.instruction.findUnique({ where: { id: instructionId } });
    if (!instruction || instruction.companyId !== user.companyId) throw new LogbookError('introuvable', 'Consigne introuvable.', 404);
    const versionNumber = instruction.currentVersion + 1;
    const version = await tx.instructionVersion.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        instructionId: instruction.id,
        version: versionNumber,
        title: String(body.title || ''),
        body: String(body.body || ''),
        createdBy: user.sub,
      },
    });
    await tx.instruction.update({ where: { id: instruction.id }, data: { currentVersion: versionNumber } });
    return version;
  });
}

export async function acknowledgeInstruction(user, instructionId, body = {}) {
  const agent = await resolveLinkedAgent(user);
  if (body.agent_id && body.agent_id !== agent.id) {
    throw new LogbookError('accuse_usurpe', 'Un accusé de lecture ne peut pas être enregistré au nom d’un autre agent.', 403);
  }
  const instruction = await prisma.instruction.findUnique({ where: { id: instructionId } });
  if (!instruction || instruction.companyId !== user.companyId) throw new LogbookError('introuvable', 'Consigne introuvable.', 404);
  if (!activeNow(instruction)) throw new LogbookError('consigne_inactive', 'Consigne non applicable ou expirée.', 409);
  const version = await prisma.instructionVersion.findUnique({
    where: { instructionId_version: { instructionId: instruction.id, version: instruction.currentVersion } },
  });
  const existing = await prisma.instructionAcknowledgement.findUnique({
    where: { versionId_agentId: { versionId: version.id, agentId: agent.id } },
  });
  if (existing) return existing;
  return prisma.instructionAcknowledgement.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      versionId: version.id,
      agentId: agent.id,
      userId: user.sub,
    },
  });
}

export async function listInstructions(user, query = {}) {
  const rows = await prisma.instruction.findMany({
    where: {
      companyId: user.companyId,
      ...(query.site_id ? { siteId: String(query.site_id) } : {}),
    },
    include: { versions: { orderBy: { version: 'asc' } } },
    orderBy: { currentVersion: 'desc' },
  });
  return rows.map((row) => ({ ...row, active: activeNow(row) }));
}

export async function missingRequiredAcknowledgements(companyId, agentId, siteId, postId) {
  const now = new Date();
  const instructions = await prisma.instruction.findMany({
    where: {
      companyId,
      ackRequired: true,
      OR: [{ siteId: null }, { siteId: siteId || undefined }, { postId: postId || undefined }],
    },
  });
  const missing = [];
  for (const instruction of instructions) {
    if (!activeNow(instruction, now)) continue;
    if (instruction.siteId && siteId && instruction.siteId !== siteId) continue;
    if (instruction.postId && postId && instruction.postId !== postId) continue;
    const version = await prisma.instructionVersion.findUnique({
      where: { instructionId_version: { instructionId: instruction.id, version: instruction.currentVersion } },
    });
    const ack = await prisma.instructionAcknowledgement.findUnique({
      where: { versionId_agentId: { versionId: version.id, agentId } },
    });
    if (!ack) missing.push(instruction.id);
  }
  return missing;
}
