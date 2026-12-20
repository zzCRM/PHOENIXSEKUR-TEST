import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';

const LOCK_MS = 30 * 1000;
const SATURATION_DEPTH = 500;
const RESERVED_SLOTS = 8;

export async function enqueueCriticalJob({
  companyId,
  alertId = null,
  kind,
  idempotencyKey,
  payload = {},
  priority = 100,
}) {
  const existing = await prisma.ptiCriticalJob.findUnique({
    where: { companyId_idempotencyKey: { companyId, idempotencyKey } },
  });
  if (existing) return existing;
  const pending = await prisma.ptiCriticalJob.count({
    where: { status: { in: ['pending', 'retry', 'running'] } },
  });
  return prisma.ptiCriticalJob.create({
    data: {
      id: randomUUID(),
      companyId,
      alertId,
      kind,
      idempotencyKey,
      payload: { ...payload, saturated: pending >= SATURATION_DEPTH },
      priority,
      status: 'pending',
    },
  });
}

export async function recoverStuckCriticalJobs({ now = new Date() } = {}) {
  const stuck = await prisma.ptiCriticalJob.updateMany({
    where: { status: 'running', lockedUntil: { lt: now } },
    data: { status: 'retry', lockedBy: null, lockedUntil: null, nextRunAt: now },
  });
  return stuck.count;
}

export async function claimCriticalJob(workerId, { now = new Date() } = {}) {
  const rows = await prisma.$queryRaw`
    UPDATE pti_critical_jobs
    SET status = 'running',
        locked_by = ${workerId},
        locked_until = ${new Date(now.getTime() + LOCK_MS)},
        attempts = attempts + 1,
        started_at = ${now}
    WHERE id = (
      SELECT id FROM pti_critical_jobs
      WHERE status IN ('pending', 'retry')
        AND next_run_at <= ${now}
        AND (locked_until IS NULL OR locked_until < ${now})
      ORDER BY priority DESC, next_run_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *
  `;
  return rows[0] || null;
}

export async function finishCriticalJob(job, { ok, error } = {}) {
  if (ok) {
    return prisma.ptiCriticalJob.update({
      where: { id: job.id },
      data: { status: 'success', lockedBy: null, lockedUntil: null, lastError: null, finishedAt: new Date() },
    });
  }
  const attempts = Number(job.attempts || 1);
  const retry = attempts < Number(job.max_attempts || job.maxAttempts || 12);
  return prisma.ptiCriticalJob.update({
    where: { id: job.id },
    data: {
      status: retry ? 'retry' : 'failed',
      lockedBy: null,
      lockedUntil: null,
      lastError: error || 'echec',
      nextRunAt: new Date(Date.now() + Math.min(30_000, 500 * (2 ** attempts))),
    },
  });
}

export async function criticalQueueHealth({ now = new Date() } = {}) {
  const [pending, running, failed, oldest] = await Promise.all([
    prisma.ptiCriticalJob.count({ where: { status: { in: ['pending', 'retry'] } } }),
    prisma.ptiCriticalJob.count({ where: { status: 'running' } }),
    prisma.ptiCriticalJob.count({ where: { status: 'failed' } }),
    prisma.ptiCriticalJob.findFirst({
      where: { status: { in: ['pending', 'retry'] } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const oldestAgeMs = oldest ? now.getTime() - oldest.createdAt.getTime() : 0;
  return {
    pending,
    running,
    failed,
    reserved_slots: RESERVED_SLOTS,
    saturated: pending >= SATURATION_DEPTH,
    oldest_pending_ms: oldestAgeMs,
    available: failed === 0 || pending < SATURATION_DEPTH,
    notice: 'La file critique est distincte des rapports et des remontées GPS ordinaires.',
  };
}

export { RESERVED_SLOTS, SATURATION_DEPTH };
