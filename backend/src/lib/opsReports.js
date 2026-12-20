import { jsPDF } from 'jspdf';
import { prisma } from './prisma.js';
import { buildXlsx } from './xlsxExport.js';
import { OpsError } from './opsState.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);

function requireExport(user) {
  if (user.role === 'client') return;
  if (!STAFF.has(user.role) && user.role !== 'agent' && user.role !== 'user') {
    throw new OpsError('export_interdit', 'Export non autorisé.', 403);
  }
}

function pdfFromLines(title, lines, filename) {
  const doc = new jsPDF();
  doc.text(title, 14, 16);
  lines.slice(0, 40).forEach((line, index) => {
    doc.text(String(line).slice(0, 110), 14, 26 + index * 6);
  });
  return {
    contentType: 'application/pdf',
    buffer: Buffer.from(doc.output('arraybuffer')),
    filename,
  };
}

export async function exportOps(user, kind, { format = 'pdf', siteId } = {}) {
  requireExport(user);
  if (user.role === 'client' && !['interventions', 'qualite', 'non_conformites', 'actions'].includes(kind)) {
    throw new OpsError('export_interdit', 'Export client limité aux rapports autorisés.', 403);
  }
  const companyId = user.companyId;
  const siteFilter = siteId ? { siteId } : {};

  if (kind === 'visiteurs') {
    const visits = await prisma.opsVisitorVisit.findMany({ where: { companyId, ...siteFilter }, orderBy: { createdAt: 'desc' }, take: 500 });
    const visitors = await prisma.opsVisitor.findMany({ where: { companyId } });
    const byId = Object.fromEntries(visitors.map((row) => [row.id, row]));
    const rows = [['visite', 'nom', 'prenom', 'societe', 'site', 'statut', 'arrivee', 'depart']];
    for (const visit of visits) {
      const visitor = byId[visit.visitorId] || {};
      rows.push([
        visit.id,
        visitor.lastName || '',
        visitor.firstName || '',
        visitor.companyName || '',
        visit.siteId,
        visit.status,
        visit.arrivedAt ? visit.arrivedAt.toISOString() : '',
        visit.departedAt ? visit.departedAt.toISOString() : '',
      ]);
    }
    if (format === 'xlsx') {
      return { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buildXlsx(rows), filename: 'registre-visiteurs.xlsx' };
    }
    return pdfFromLines('Phoenix Sekur — registre visiteurs', rows.map((row) => row.join(' | ')), 'registre-visiteurs.pdf');
  }

  if (kind === 'cles') {
    const movements = await prisma.opsKeyMovement.findMany({ where: { companyId, ...siteFilter }, orderBy: { createdAt: 'desc' }, take: 500 });
    const rows = [['mouvement', 'cle', 'type', 'acteur', 'beneficiaire', 'heure']];
    for (const row of movements) rows.push([row.id, row.keyId, row.kind, row.actorId, row.beneficiary || '', row.createdAt.toISOString()]);
    if (format === 'xlsx') {
      return { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buildXlsx(rows), filename: 'registre-cles.xlsx' };
    }
    return pdfFromLines('Phoenix Sekur — registre des clés', rows.map((row) => row.join(' | ')), 'registre-cles.pdf');
  }

  if (kind === 'passations') {
    const rows = await prisma.opsServiceHandover.findMany({ where: { companyId, ...siteFilter }, take: 200 });
    return pdfFromLines('Phoenix Sekur — passations', rows.map((row) => `${row.id} ${row.status} ${row.siteId}`), 'passations.pdf');
  }
  if (kind === 'interventions') {
    const rows = await prisma.opsFieldIntervention.findMany({ where: { companyId, ...siteFilter }, take: 200 });
    return pdfFromLines('Phoenix Sekur — interventions', rows.map((row) => `${row.id} ${row.status} ${row.reason}`), 'interventions.pdf');
  }
  if (kind === 'qualite') {
    const rows = await prisma.opsQualityInspection.findMany({ where: { companyId }, take: 200 });
    return pdfFromLines('Phoenix Sekur — contrôles qualité', rows.map((row) => `${row.id} ${row.kind} score=${row.score} critique=${row.criticalFail}`), 'qualite.pdf');
  }
  if (kind === 'non_conformites') {
    const rows = await prisma.opsNonConformity.findMany({ where: { companyId }, take: 200 });
    return pdfFromLines('Phoenix Sekur — non-conformités', rows.map((row) => `${row.id} ${row.severity} ${row.status}`), 'non-conformites.pdf');
  }
  if (kind === 'actions') {
    const rows = await prisma.opsCorrectiveAction.findMany({ where: { companyId }, take: 200 });
    return pdfFromLines('Phoenix Sekur — actions correctives', rows.map((row) => `${row.id} ${row.status}`), 'actions-correctives.pdf');
  }
  if (kind === 'materiel') {
    const rows = await prisma.opsEquipmentAsset.findMany({ where: { companyId }, take: 200 });
    return pdfFromLines('Phoenix Sekur — inventaire matériel', rows.map((row) => `${row.reference} ${row.name} ${row.status}`), 'materiel.pdf');
  }
  if (kind === 'taches') {
    const rows = await prisma.opsOperationalTask.findMany({ where: { companyId }, take: 200 });
    return pdfFromLines('Phoenix Sekur — tâches', rows.map((row) => `${row.title} ${row.status}`), 'taches.pdf');
  }
  throw new OpsError('export_inconnu', 'Type d’export inconnu.', 400);
}
