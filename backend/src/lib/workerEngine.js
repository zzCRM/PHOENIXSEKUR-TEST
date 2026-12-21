import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { detectAllCompanies, detectCompany } from './supervisionDetect.js';
import { processNotificationQueue } from './notificationService.js';
import { generateDueRandomRounds } from './randomRoundPlanner.js';
import { escalateDueAlerts } from './escalationService.js';
import { runDueSupervisionReports } from './supervisionReports.js';
import { expireDuePendingSessions } from './clockingService.js';
import {
  claimCriticalJob,
  finishCriticalJob,
  recoverStuckCriticalJobs,
  RESERVED_SLOTS,
} from './ptiCriticalQueue.js';
import {
  escalateDuePtiAlerts,
  processDueCheckIns,
  processNotifyJob,
  supervisePtiDevices,
  transmitDuePreAlerts,
} from './ptiEngine.js';

const LOCK_MS = 2 * 60 * 1000;
const STALE_WORKER_MS = 90 * 1000;

export const JOB_KINDS = [
  'supervision_tick',
  'notification_tick',
  'escalation_tick',
  'random_round_tick',
  'report_tick',
  'pending_expiry_tick',
  'snapshot_tick',
  'pti_tick',
  'ops_tick',
  'hr_tick',
];

function backoffMs(attempts) {
  return Math.min(15 * 60 * 1000, 1000 * (2 ** Math.max(0, attempts)));
}

export async function ensurePeriodicJobs() {
  const bucket = new Date();
  bucket.setSeconds(0, 0);
  for (const kind of JOB_KINDS) {
    const key = `${kind}:${bucket.toISOString()}`;
    await prisma.workerJob.upsert({
      where: { kind_idempotencyKey: { kind, idempotencyKey: key } },
      create: {
        id: randomUUID(),
        kind,
        idempotencyKey: key,
        status: 'pending',
        nextRunAt: new Date(),
      },
      update: {},
    });
  }
}

export async function recoverStuckJobs({ now = new Date() } = {}) {
  const stuck = await prisma.workerJob.updateMany({
    where: { status: 'running', lockedUntil: { lt: now } },
    data: { status: 'retry', lockedBy: null, lockedUntil: null, nextRunAt: now },
  });
  return stuck.count;
}

export async function claimJob(workerId, { now = new Date() } = {}) {
  const rows = await prisma.$queryRaw`
    UPDATE worker_jobs
    SET status = 'running',
        locked_by = ${workerId},
        locked_until = ${new Date(now.getTime() + LOCK_MS)},
        attempts = attempts + 1,
        updated_at = ${now}
    WHERE id = (
      SELECT id FROM worker_jobs
      WHERE status IN ('pending', 'retry')
        AND next_run_at <= ${now}
        AND (locked_until IS NULL OR locked_until < ${now})
      ORDER BY next_run_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *
  `;
  return rows[0] || null;
}

async function runKind(job) {
  const payload = job.payload || {};
  if (job.kind === 'supervision_tick') {
    return payload.companyId ? detectCompany(payload.companyId) : detectAllCompanies();
  }
  if (job.kind === 'notification_tick') return processNotificationQueue();
  if (job.kind === 'escalation_tick') return escalateDueAlerts();
  if (job.kind === 'random_round_tick') return generateDueRandomRounds();
  if (job.kind === 'report_tick') return runDueSupervisionReports();
  if (job.kind === 'pending_expiry_tick') return expireDuePendingSessions();
  if (job.kind === 'snapshot_tick') return writeSnapshots();
  if (job.kind === 'pti_tick') {
    const pre = await transmitDuePreAlerts();
    const checks = await processDueCheckIns();
    const escalated = await escalateDuePtiAlerts();
    const devices = await supervisePtiDevices();
    return { pre: pre.length, checks: checks.length, escalated: escalated.length, devices: devices.length };
  }
  if (job.kind === 'ops_tick') {
    const { detectOpsAllCompanies } = await import('./opsDetect.js');
    const result = await detectOpsAllCompanies();
    return { companies: result.length, pti_queue: false };
  }
  if (job.kind === 'hr_tick') {
    const { detectHrAllCompanies } = await import('./hrDetect.js');
    const result = await detectHrAllCompanies();
    return { companies: result.length, pti_queue: false };
  }
  return { ignored: true };
}

async function runCriticalKind(job) {
  if (job.kind === 'pti_notify') return processNotifyJob(job);
  return { ignored: true };
}

export async function drainCriticalQueue(workerId, { slots = RESERVED_SLOTS } = {}) {
  await recoverStuckCriticalJobs();
  const claimed = [];
  for (let i = 0; i < slots; i += 1) {
    const job = await claimCriticalJob(workerId);
    if (!job) break;
    try {
      if (process.env.PHOENIX_TEST_FAIL_PTI_NOTIFY === '1' && job.kind === 'pti_notify') {
        throw new Error('Échec de notification PTI simulé.');
      }
      const result = await runCriticalKind(job);
      await finishCriticalJob(job, { ok: true });
      claimed.push({ ok: true, result });
    } catch (err) {
      await finishCriticalJob(job, { ok: false, error: err.message });
      claimed.push({ ok: false, error: err.message });
    }
  }
  return claimed;
}

async function writeSnapshots() {
  const companies = await prisma.company.findMany({ select: { id: true } });
  for (const company of companies) {
    const open = await prisma.operationalAlert.count({
      where: { companyId: company.id, status: { notIn: ['resolue', 'cloturee', 'annulee'] } },
    });
    await prisma.operationalSnapshot.create({
      data: {
        id: randomUUID(),
        companyId: company.id,
        payload: { open_alerts: open },
      },
    });
  }
  return { companies: companies.length };
}

export async function executeClaimedJob(job, workerId) {
  const execution = await prisma.workerExecution.create({
    data: {
      id: randomUUID(),
      jobId: job.id,
      workerId,
      status: 'running',
    },
  });
  try {
    if (process.env.PHOENIX_TEST_FAIL_WORKER === '1' && job.kind === 'supervision_tick') {
      throw new Error('Échec worker simulé.');
    }
    const normalized = {
      ...job,
      kind: job.kind,
      payload: job.payload || {},
      attempts: job.attempts,
      maxAttempts: job.maxAttempts || job.max_attempts,
    };
    const result = await runKind(normalized);
    await prisma.workerExecution.update({
      where: { id: execution.id },
      data: { status: 'success', finishedAt: new Date(), result: result || {} },
    });
    await prisma.workerJob.update({
      where: { id: job.id },
      data: { status: 'success', lockedBy: null, lockedUntil: null, lastError: null },
    });
    await touchHeartbeat(workerId, { success: true });
    return { ok: true, result };
  } catch (err) {
    const attempts = Number(job.attempts || 1);
    const retry = attempts < Number(job.max_attempts || job.maxAttempts || 8);
    await prisma.workerExecution.update({
      where: { id: execution.id },
      data: { status: 'failure', finishedAt: new Date(), error: err.message },
    });
    await prisma.workerJob.update({
      where: { id: job.id },
      data: {
        status: retry ? 'retry' : 'failed',
        lockedBy: null,
        lockedUntil: null,
        lastError: err.message,
        nextRunAt: new Date(Date.now() + backoffMs(attempts)),
      },
    });
    await touchHeartbeat(workerId, { success: false, error: err.message });
    return { ok: false, error: err.message, retry };
  }
}

export async function touchHeartbeat(workerId, { success, error } = {}) {
  const now = new Date();
  await prisma.workerHeartbeat.upsert({
    where: { workerId },
    create: {
      id: randomUUID(),
      workerId,
      lastSeenAt: now,
      lastSuccessAt: success ? now : null,
      lastFailureAt: success === false ? now : null,
      lastError: error || null,
      status: success === false ? 'degraded' : 'ok',
    },
    update: {
      lastSeenAt: now,
      ...(success ? { lastSuccessAt: now, status: 'ok', lastError: null } : {}),
      ...(success === false ? { lastFailureAt: now, lastError: error || null, status: 'degraded' } : {}),
    },
  });
}

export async function workerHealth({ now = new Date() } = {}) {
  const rows = await prisma.workerHeartbeat.findMany({ orderBy: { lastSeenAt: 'desc' } });
  const workers = rows.map((row) => {
    const stale = now.getTime() - row.lastSeenAt.getTime() > STALE_WORKER_MS;
    return {
      worker_id: row.workerId,
      last_seen_at: row.lastSeenAt,
      last_success_at: row.lastSuccessAt,
      last_failure_at: row.lastFailureAt,
      last_error: row.lastError,
      status: stale ? 'indisponible' : row.status,
      stale,
    };
  });
  return {
    available: workers.some((row) => !row.stale),
    workers,
    stale_after_ms: STALE_WORKER_MS,
  };
}

export async function runWorkerOnce(workerId = `worker-${process.pid}`) {
  const critical = await drainCriticalQueue(workerId);
  await recoverStuckJobs();
  await ensurePeriodicJobs();
  await touchHeartbeat(workerId, {});
  const claimed = [];
  for (let i = 0; i < 4; i += 1) {
    const job = await claimJob(workerId);
    if (!job) break;
    claimed.push(await executeClaimedJob(job, workerId));
  }
  return { critical, ordinary: claimed };
}

export async function startWorkerLoop({ workerId = `worker-${process.pid}`, intervalMs = 15000 } = {}) {
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    try {
      await runWorkerOnce(workerId);
    } catch (err) {
      await touchHeartbeat(workerId, { success: false, error: err.message }).catch(() => null);
    }
  };
  await tick();
  const timer = setInterval(tick, intervalMs);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
