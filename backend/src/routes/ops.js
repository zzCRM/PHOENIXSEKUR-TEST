import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { OpsError } from '../lib/opsState.js';
import { exportOps } from '../lib/opsReports.js';
import {
  ackMessage,
  acknowledgeHandover,
  arriveVisit,
  assignBadge,
  assignEquipment,
  cancelHandover,
  completeTask,
  correctKeyMovement,
  createAccessAuthorization,
  createBadge,
  createChecklistTemplate,
  createCorrectiveAction,
  createEquipment,
  createHandover,
  createIntervention,
  createKey,
  createNonConformity,
  createQualityTemplate,
  createTask,
  createVisitor,
  departVisit,
  executeChecklist,
  listKeys,
  listMessages,
  listPresentVisitors,
  listVisits,
  loanKey,
  markKeyLost,
  opsClientPortal,
  opsOverview,
  recordAccessEvent,
  recordVehicle,
  returnBadge,
  returnEquipment,
  returnKey,
  sendInternalMessage,
  startInspection,
  submitInspection,
  syncOffline,
  transferKey,
  transitionIntervention,
  transmitHandover,
  updateCorrectiveAction,
} from '../lib/opsEngine.js';

const router = Router();
router.use(requireAuth);

function send(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Erreur exploitation' : err.message, code: err.code || undefined });
}

router.get('/overview', async (req, res) => {
  try { res.json(await opsOverview(req.user, req.query || {})); } catch (err) { send(res, err); }
});
router.get('/portal', async (req, res) => {
  try { res.json(await opsClientPortal(req.user)); } catch (err) { send(res, err); }
});
router.get('/export/:kind', async (req, res) => {
  try {
    const file = await exportOps(req.user, req.params.kind, { format: req.query.format, siteId: req.query.site_id });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (err) { send(res, err); }
});

router.post('/visitors', async (req, res) => {
  try { res.status(201).json(await createVisitor(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.get('/visits/present', async (req, res) => {
  try { res.json(await listPresentVisitors(req.user, { siteId: req.query.site_id })); } catch (err) { send(res, err); }
});
router.get('/visits', async (req, res) => {
  try { res.json(await listVisits(req.user, { siteId: req.query.site_id })); } catch (err) { send(res, err); }
});
router.post('/visits/:id/arrive', async (req, res) => {
  try { res.json(await arriveVisit(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/visits/:id/depart', async (req, res) => {
  try { res.json(await departVisit(req.user, req.params.id)); } catch (err) { send(res, err); }
});
router.post('/badges', async (req, res) => {
  try { res.status(201).json(await createBadge(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/badges/:id/assign', async (req, res) => {
  try { res.json(await assignBadge(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/badges/:id/return', async (req, res) => {
  try { res.json(await returnBadge(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/access/authorizations', async (req, res) => {
  try { res.status(201).json(await createAccessAuthorization(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/access/events', async (req, res) => {
  try { res.status(201).json(await recordAccessEvent(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/vehicles', async (req, res) => {
  try { res.status(201).json(await recordVehicle(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.get('/keys', async (req, res) => {
  try { res.json(await listKeys(req.user, { siteId: req.query.site_id })); } catch (err) { send(res, err); }
});
router.post('/keys', async (req, res) => {
  try { res.status(201).json(await createKey(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/keys/:id/loan', async (req, res) => {
  try { res.json(await loanKey(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/keys/:id/return', async (req, res) => {
  try { res.json(await returnKey(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/keys/:id/transfer', async (req, res) => {
  try { res.json(await transferKey(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/keys/:id/lost', async (req, res) => {
  try { res.json(await markKeyLost(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/keys/:id/correct', async (req, res) => {
  try { res.json(await correctKeyMovement(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/handovers', async (req, res) => {
  try { res.status(201).json(await createHandover(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/handovers/:id/transmit', async (req, res) => {
  try { res.json(await transmitHandover(req.user, req.params.id)); } catch (err) { send(res, err); }
});
router.post('/handovers/:id/ack', async (req, res) => {
  try { res.json(await acknowledgeHandover(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/handovers/:id/cancel', async (req, res) => {
  try { res.json(await cancelHandover(req.user, req.params.id, req.body?.reason)); } catch (err) { send(res, err); }
});
router.post('/interventions', async (req, res) => {
  try { res.status(201).json(await createIntervention(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/interventions/:id/transition', async (req, res) => {
  try { res.json(await transitionIntervention(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/quality/templates', async (req, res) => {
  try { res.status(201).json(await createQualityTemplate(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/quality/inspections', async (req, res) => {
  try { res.status(201).json(await startInspection(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/quality/inspections/:id/submit', async (req, res) => {
  try { res.json(await submitInspection(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/non-conformities', async (req, res) => {
  try { res.status(201).json(await createNonConformity(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/corrective-actions', async (req, res) => {
  try { res.status(201).json(await createCorrectiveAction(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/corrective-actions/:id', async (req, res) => {
  try { res.json(await updateCorrectiveAction(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/checklists/templates', async (req, res) => {
  try { res.status(201).json(await createChecklistTemplate(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/checklists/executions', async (req, res) => {
  try { res.status(201).json(await executeChecklist(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/tasks', async (req, res) => {
  try { res.status(201).json(await createTask(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/tasks/:id/complete', async (req, res) => {
  try { res.json(await completeTask(req.user, req.params.id)); } catch (err) { send(res, err); }
});
router.post('/equipment', async (req, res) => {
  try { res.status(201).json(await createEquipment(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/equipment/:id/assign', async (req, res) => {
  try { res.json(await assignEquipment(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/equipment/:id/return', async (req, res) => {
  try { res.json(await returnEquipment(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.get('/messages', async (req, res) => {
  try { res.json(await listMessages(req.user)); } catch (err) { send(res, err); }
});
router.post('/messages', async (req, res) => {
  try { res.status(201).json(await sendInternalMessage(req.user, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/messages/:id/ack', async (req, res) => {
  try { res.json(await ackMessage(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});
router.post('/offline/sync', async (req, res) => {
  try { res.json(await syncOffline(req.user, req.body || {})); } catch (err) { send(res, err); }
});

export default router;
export { OpsError };
