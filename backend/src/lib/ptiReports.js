import { jsPDF } from 'jspdf';
import { prisma } from './prisma.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);

export async function buildPtiInterventionReport(user, alertId) {
  if (!STAFF.has(user.role)) {
    const error = new Error('Rapport réservé aux responsables.');
    error.status = 403;
    throw error;
  }
  const alert = await prisma.ptiAlert.findUnique({ where: { id: alertId } });
  if (!alert || alert.companyId !== user.companyId) {
    const error = new Error('Alerte introuvable.');
    error.status = 404;
    throw error;
  }
  const [events, deliveries, acks, escalations, interventions] = await Promise.all([
    prisma.ptiAlertEvent.findMany({ where: { alertId }, orderBy: { createdAt: 'asc' } }),
    prisma.ptiDelivery.findMany({ where: { alertId } }),
    prisma.ptiAcknowledgement.findMany({ where: { alertId } }),
    prisma.ptiEscalation.findMany({ where: { alertId } }),
    prisma.ptiIntervention.findMany({ where: { alertId } }),
  ]);
  const doc = new jsPDF();
  const lines = [
    'Phoenix Sekur — rapport d’intervention PTI',
    'Document de test. Pas un dispositif certifié.',
    `Référence : ${alert.id}`,
    `Agent : ${alert.agentId}`,
    `Site / poste : ${alert.siteId || 'inconnu'} / ${alert.postId || 'inconnu'}`,
    `Déclenchement : ${alert.alertType} (${alert.triggerKind})`,
    `Réception serveur : ${alert.receivedAt.toISOString()}`,
    `Statut : ${alert.status}`,
    `Localisation : ${alert.locationState}`,
    `Mode test : ${alert.testMode ? 'oui' : 'non'}`,
    `Notifications : ${deliveries.length} (envoi ≠ intervention)`,
    `Acquittements : ${acks.length} (acquittement ≠ résolution)`,
    `Escalades : ${escalations.length}`,
    `Intervenants : ${interventions.map((row) => row.assigneeId || 'non affecté').join(', ') || 'aucun'}`,
    `Mise en sécurité : ${alert.securedAt ? alert.securedAt.toISOString() : 'non confirmée'}`,
    `Clôture : ${alert.closeReason || 'ouverte'}`,
    'Chronologie :',
    ...events.map((event) => `${event.createdAt.toISOString()} ${event.kind} ${event.fromStatus || ''}→${event.toStatus || ''}`),
  ];
  lines.slice(0, 42).forEach((line, index) => {
    doc.text(String(line).slice(0, 110), 14, 16 + index * 6);
  });
  return {
    contentType: 'application/pdf',
    buffer: Buffer.from(doc.output('arraybuffer')),
    filename: `pti-intervention-${alert.id}.pdf`,
    client_portal: false,
  };
}
