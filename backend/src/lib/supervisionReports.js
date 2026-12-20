import { randomUUID } from 'node:crypto';
import { jsPDF } from 'jspdf';
import { prisma } from './prisma.js';
import { buildXlsx } from './xlsxExport.js';

const KINDS = [
  'quotidien',
  'couverture',
  'anomalies',
  'rondes',
  'retards_absences',
  'incidents',
  'alertes_non_traitees',
];

function requireStaff(user) {
  if (!['admin', 'supervisor', 'superadmin'].includes(user.role)) {
    const error = new Error('Export réservé aux responsables.');
    error.status = 403;
    error.code = 'export_non_autorise';
    throw error;
  }
}

async function rowsFor(companyId, kind) {
  if (kind === 'couverture') {
    const vacations = await prisma.vacation.findMany({ where: { companyId }, include: { assignments: true } });
    return [['vacation', 'site', 'poste', 'attendu', 'affectes', 'statut'], ...vacations.map((row) => [
      row.id, row.siteId, row.postId, row.requiredHeadcount, row.assignments.length, row.status,
    ])];
  }
  if (kind === 'rondes') {
    const runs = await prisma.roundRun.findMany({ where: { companyId } });
    return [['ronde', 'site', 'agent', 'statut'], ...runs.map((row) => [row.id, row.siteId, row.agentId, row.status])];
  }
  if (kind === 'incidents') {
    const incidents = await prisma.incidentCase.findMany({ where: { companyId } });
    return [['incident', 'site', 'gravite', 'statut'], ...incidents.map((row) => [row.reference, row.siteId, row.severity, row.status])];
  }
  const alerts = await prisma.operationalAlert.findMany({
    where: {
      companyId,
      ...(kind === 'alertes_non_traitees' ? { status: { notIn: ['resolue', 'cloturee', 'annulee'] }, acknowledgedAt: null } : {}),
      ...(kind === 'retards_absences' ? { alertType: { in: ['retard', 'absence'] } } : {}),
    },
  });
  return [['alerte', 'type', 'gravite', 'statut', 'site'], ...alerts.map((row) => [row.id, row.alertType, row.severity, row.status, row.siteId])];
}

export async function buildSupervisionReport(user, { kind = 'quotidien', format = 'xlsx' } = {}) {
  requireStaff(user);
  if (!KINDS.includes(kind)) {
    const error = new Error('Type de rapport inconnu.');
    error.status = 400;
    throw error;
  }
  const rows = await rowsFor(user.companyId, kind);
  if (format === 'pdf') {
    const doc = new jsPDF();
    doc.text(`Phoenix Sekur — ${kind}`, 14, 16);
    rows.slice(0, 40).forEach((row, index) => {
      doc.text(row.map((cell) => String(cell ?? '')).join(' | ').slice(0, 110), 14, 28 + index * 6);
    });
    return { contentType: 'application/pdf', buffer: Buffer.from(doc.output('arraybuffer')), filename: `supervision-${kind}.pdf` };
  }
  return { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buildXlsx(rows), filename: `supervision-${kind}.xlsx` };
}

export async function scheduleSupervisionReport(user, body = {}) {
  requireStaff(user);
  const recipients = Array.isArray(body.recipients) ? body.recipients : [];
  for (const recipient of recipients) {
    if (!/@lot6\.test$|@example\.test$|@phoenix\.test$/i.test(String(recipient))) {
      const error = new Error('Les rapports de test n’acceptent que des destinataires fictifs.');
      error.status = 403;
      error.code = 'destinataire_reel_interdit';
      throw error;
    }
  }
  return prisma.supervisionReportSchedule.upsert({
    where: { companyId_kind: { companyId: user.companyId, kind: body.kind || 'quotidien' } },
    create: {
      id: randomUUID(),
      companyId: user.companyId,
      kind: body.kind || 'quotidien',
      frequency: body.frequency || 'daily',
      recipients,
      enabled: body.enabled !== false,
    },
    update: {
      frequency: body.frequency || 'daily',
      recipients,
      enabled: body.enabled !== false,
    },
  });
}

export async function runDueSupervisionReports({ now = new Date() } = {}) {
  const rows = await prisma.supervisionReportSchedule.findMany({ where: { enabled: true } });
  const ran = [];
  for (const row of rows) {
    if (row.lastRunAt && now - row.lastRunAt < 20 * 3600 * 1000) continue;
    await prisma.supervisionReportSchedule.update({ where: { id: row.id }, data: { lastRunAt: now } });
    ran.push({ id: row.id, kind: row.kind, recipients: row.recipients, delivered: false, reason: 'file_interne_seulement' });
  }
  return ran;
}

export { KINDS };
