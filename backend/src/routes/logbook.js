import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  LogbookError,
  archiveEvent,
  correctEvent,
  createCategory,
  createManualEvent,
  FUTURE_EVENT_CONTRACTS,
  listCategories,
  listEvents,
} from '../lib/logbookService.js';
import {
  assignIncident,
  changeIncidentStatus,
  getIncident,
  listIncidents,
  openIncident,
} from '../lib/incidentService.js';
import {
  acknowledgeInstruction,
  createInstruction,
  listInstructions,
  publishInstructionVersion,
} from '../lib/instructionService.js';
import { buildXlsx } from '../lib/xlsxExport.js';
import { renderMainCourantePdf } from '../lib/mainCouranteReport.js';

const router = Router();
router.use(requireAuth);

function send(res, err) {
  if (err instanceof LogbookError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error('Logbook error', err);
  return res.status(500).json({ error: err.message || 'Erreur de main courante' });
}

router.get('/events', async (req, res) => {
  try { res.json(await listEvents(req.user, req.query)); } catch (err) { send(res, err); }
});
router.post('/events', async (req, res) => {
  try { res.status(201).json(await createManualEvent(req.user, req.body)); } catch (err) { send(res, err); }
});
router.post('/events/:id/correct', async (req, res) => {
  try { res.json(await correctEvent(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.post('/events/:id/archive', async (req, res) => {
  try { res.json(await archiveEvent(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.get('/categories', async (req, res) => {
  try { res.json(await listCategories(req.user, req.query)); } catch (err) { send(res, err); }
});
router.post('/categories', async (req, res) => {
  try { res.status(201).json(await createCategory(req.user, req.body)); } catch (err) { send(res, err); }
});
router.get('/contracts/future-events', async (req, res) => {
  res.json({ operational: false, events: FUTURE_EVENT_CONTRACTS });
});

router.get('/incidents', async (req, res) => {
  try { res.json(await listIncidents(req.user)); } catch (err) { send(res, err); }
});
router.post('/incidents', async (req, res) => {
  try { res.status(201).json(await openIncident(req.user, req.body)); } catch (err) { send(res, err); }
});
router.get('/incidents/:id', async (req, res) => {
  try { res.json(await getIncident(req.user, req.params.id)); } catch (err) { send(res, err); }
});
router.post('/incidents/:id/assign', async (req, res) => {
  try { res.json(await assignIncident(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.post('/incidents/:id/status', async (req, res) => {
  try { res.json(await changeIncidentStatus(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});

router.get('/instructions', async (req, res) => {
  try { res.json(await listInstructions(req.user, req.query)); } catch (err) { send(res, err); }
});
router.post('/instructions', async (req, res) => {
  try { res.status(201).json(await createInstruction(req.user, req.body)); } catch (err) { send(res, err); }
});
router.post('/instructions/:id/versions', async (req, res) => {
  try { res.status(201).json(await publishInstructionVersion(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.post('/instructions/:id/ack', async (req, res) => {
  try { res.status(201).json(await acknowledgeInstruction(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});

router.get('/export.xlsx', async (req, res) => {
  try {
    const events = await listEvents(req.user, req.query);
    const rows = [['id', 'origine', 'categorie', 'gravite', 'site', 'agent', 'auteur', 'description', 'serveur']];
    for (const event of events) {
      rows.push([event.id, event.origin, event.category, event.severity, event.site_id, event.agent_id, event.author_user_id, event.description, event.server_at]);
    }
    const buffer = buildXlsx(rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="main-courante.xlsx"');
    res.send(buffer);
  } catch (err) { send(res, err); }
});

router.get('/incidents/:id/export.xlsx', async (req, res) => {
  try {
    const incident = await getIncident(req.user, req.params.id);
    const rows = [['reference', 'statut', 'gravite', 'site', 'description', 'action', 'de', 'vers', 'commentaire']];
    for (const action of incident.actions || []) {
      rows.push([incident.reference, incident.status, incident.severity, incident.siteId, incident.description, action.kind, action.fromStatus, action.toStatus, action.comment]);
    }
    const buffer = buildXlsx(rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${incident.reference}.xlsx"`);
    res.send(buffer);
  } catch (err) { send(res, err); }
});

router.get('/export.pdf', async (req, res) => {
  try {
    const events = await listEvents(req.user, req.query);
    const lines = events.map((event) => ({
      date: String(event.server_at).slice(0, 10),
      time: String(event.server_at).slice(11, 16),
      ref: event.id.slice(0, 8),
      type: event.category,
      description: event.description,
      gps: '',
      collaborateur: event.agent_id || event.author_user_id,
      hours: '',
      site_id: event.site_id,
    }));
    const pdf = renderMainCourantePdf({ company: {}, sites: [], clients: [], lines, start: '', end: '' });
    res.setHeader('Content-Type', 'application/pdf');
    res.send(Buffer.from(pdf));
  } catch (err) { send(res, err); }
});

export default router;
