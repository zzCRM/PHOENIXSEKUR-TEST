import { randomInt, randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { assignRound, scheduleRound } from './roundService.js';

export async function createRandomRoundPlan(user, body = {}) {
  if (!['admin', 'supervisor', 'superadmin'].includes(user.role)) {
    const error = new Error('Planification réservée aux responsables.');
    error.status = 403;
    error.code = 'planning_interdit';
    throw error;
  }
  const template = await prisma.roundTemplate.findUnique({ where: { id: String(body.template_id) } });
  if (!template || template.companyId !== user.companyId) {
    const error = new Error('Modèle introuvable.');
    error.status = 404;
    throw error;
  }
  return prisma.randomRoundPlan.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      templateId: template.id,
      siteId: body.site_id || template.siteId,
      windowStart: new Date(body.window_start),
      windowEnd: new Date(body.window_end),
      frequency: Number(body.frequency) || 1,
      payload: {
        availability: body.availability || {},
        notice: 'Une ronde aléatoire n’est pas absolument imprévisible.',
      },
    },
  });
}

function pickInstant(start, end) {
  const from = start.getTime();
  const to = end.getTime();
  if (to <= from) return start;
  return new Date(from + randomInt(0, Math.max(1, to - from)));
}

export async function generateDueRandomRounds({ now = new Date() } = {}) {
  const plans = await prisma.randomRoundPlan.findMany({
    where: { status: 'planifie', windowStart: { lte: now }, generatedAt: null },
  });
  const generated = [];
  for (const plan of plans) {
    const sessions = await prisma.serviceSession.findMany({
      where: {
        companyId: plan.companyId,
        siteId: plan.siteId,
        status: { in: ['open', 'paused'] },
      },
    });
    if (!sessions.length) continue;
    const workerUser = { sub: 'worker-supervision', email: 'worker@lot6.test', role: 'admin', companyId: plan.companyId };
    for (let i = 0; i < plan.frequency; i += 1) {
      const startsAt = pickInstant(now > plan.windowStart ? now : plan.windowStart, plan.windowEnd);
      const schedule = await scheduleRound(workerUser, {
        template_id: plan.templateId,
        site_id: plan.siteId,
        kind: 'aleatoire',
        starts_at: startsAt.toISOString(),
        ends_at: plan.windowEnd.toISOString(),
      });
      const agentId = sessions[i % sessions.length].agentId;
      await assignRound(workerUser, { template_id: plan.templateId, agent_id: agentId, schedule_id: schedule.id });
      generated.push({ planId: plan.id, scheduleId: schedule.id, agentId, startsAt });
    }
    await prisma.randomRoundPlan.update({
      where: { id: plan.id },
      data: { generatedAt: now, status: 'generee' },
    });
  }
  return generated;
}

export function visibleSchedulesForAgent(schedules, { now = new Date() } = {}) {
  return schedules.filter((row) => {
    if (row.kind !== 'aleatoire') return true;
    if (!row.startsAt) return false;
    return new Date(row.startsAt) <= now;
  });
}
