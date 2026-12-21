import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  agentDossier,
  amendContract,
  answerReplacement,
  applyProposal,
  applyRecurrence,
  assignVacation,
  buildTimesheet,
  closePayroll,
  compareVersions,
  computePayroll,
  confirmVacation,
  consultPlanning,
  correctTimesheet,
  createContract,
  createPeriod,
  createVacation,
  decideLeave,
  detectConflicts,
  disableRule,
  duplicateWeek,
  eligibleReplacements,
  estimateCost,
  exportPayroll,
  hrCatalog,
  hrClientPortal,
  hrOverview,
  listContracts,
  listLeaves,
  listPlanning,
  listReplacements,
  listRules,
  listTimesheets,
  openPayroll,
  proposePlanning,
  proposeReplacement,
  publishPlanning,
  recordAbsence,
  recordAvailability,
  recordCard,
  recordTraining,
  regularizePayroll,
  requestLeave,
  requestReplacement,
  snapshotVersion,
  validateTimesheet,
} from '../lib/hrEngine.js';

const router = Router();
router.use(requireAuth);

function send(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Erreur planning RH' : err.message, code: err.code || undefined });
}

router.get('/overview', async (req, res) => { try { res.json(await hrOverview(req.user)); } catch (err) { send(res, err); } });
router.get('/catalog', async (req, res) => { try { res.json(await hrCatalog(req.user)); } catch (err) { send(res, err); } });
router.get('/portal', async (req, res) => { try { res.json(await hrClientPortal(req.user)); } catch (err) { send(res, err); } });
router.get('/rules', async (req, res) => { try { res.json(await listRules(req.user)); } catch (err) { send(res, err); } });
router.post('/rules/:code/disable', async (req, res) => { try { res.json(await disableRule(req.user, req.params.code)); } catch (err) { send(res, err); } });
router.post('/contracts', async (req, res) => { try { res.status(201).json(await createContract(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.get('/contracts', async (req, res) => { try { res.json(await listContracts(req.user, { agentId: req.query.agent_id })); } catch (err) { send(res, err); } });
router.post('/contracts/:id/amendments', async (req, res) => { try { res.status(201).json(await amendContract(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); } });
router.get('/agents/:id', async (req, res) => { try { res.json(await agentDossier(req.user, req.params.id)); } catch (err) { send(res, err); } });
router.post('/cards', async (req, res) => { try { res.status(201).json(await recordCard(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/trainings', async (req, res) => { try { res.status(201).json(await recordTraining(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.get('/planning', async (req, res) => { try { res.json(await listPlanning(req.user, req.query || {})); } catch (err) { send(res, err); } });
router.post('/vacations', async (req, res) => { try { res.status(201).json(await createVacation(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/vacations/:id/assign', async (req, res) => { try { res.json(await assignVacation(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); } });
router.post('/vacations/:id/confirm', async (req, res) => { try { res.json(await confirmVacation(req.user, req.params.id)); } catch (err) { send(res, err); } });
router.post('/conflicts', async (req, res) => { try { res.json(await detectConflicts(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/periods', async (req, res) => { try { res.status(201).json(await createPeriod(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/versions', async (req, res) => { try { res.status(201).json(await snapshotVersion(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.get('/versions/compare', async (req, res) => { try { res.json(await compareVersions(req.user, req.query.left, req.query.right)); } catch (err) { send(res, err); } });
router.post('/publish', async (req, res) => { try { res.json(await publishPlanning(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/publications/:id/consult', async (req, res) => { try { res.json(await consultPlanning(req.user, req.params.id)); } catch (err) { send(res, err); } });
router.post('/recurrence', async (req, res) => { try { res.status(201).json(await applyRecurrence(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/duplicate-week', async (req, res) => { try { res.json(await duplicateWeek(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/auto/propose', async (req, res) => { try { res.json(await proposePlanning(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/auto/apply', async (req, res) => { try { res.json(await applyProposal(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/leaves', async (req, res) => { try { res.status(201).json(await requestLeave(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.get('/leaves', async (req, res) => { try { res.json(await listLeaves(req.user)); } catch (err) { send(res, err); } });
router.post('/leaves/:id/decide', async (req, res) => { try { res.json(await decideLeave(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); } });
router.post('/absences', async (req, res) => { try { res.status(201).json(await recordAbsence(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.get('/replacements', async (req, res) => { try { res.json(await listReplacements(req.user)); } catch (err) { send(res, err); } });
router.post('/replacements', async (req, res) => { try { res.status(201).json(await requestReplacement(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/availabilities', async (req, res) => { try { res.status(201).json(await recordAvailability(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.get('/replacements/:id/eligible', async (req, res) => { try { res.json(await eligibleReplacements(req.user, req.params.id)); } catch (err) { send(res, err); } });
router.post('/replacements/:id/propose', async (req, res) => { try { res.json(await proposeReplacement(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); } });
router.post('/replacements/:id/answer', async (req, res) => { try { res.json(await answerReplacement(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); } });
router.post('/timesheets', async (req, res) => { try { res.status(201).json(await buildTimesheet(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.get('/timesheets', async (req, res) => { try { res.json(await listTimesheets(req.user)); } catch (err) { send(res, err); } });
router.post('/timesheets/:id/validate', async (req, res) => { try { res.json(await validateTimesheet(req.user, req.params.id)); } catch (err) { send(res, err); } });
router.post('/timesheets/:id/correct', async (req, res) => { try { res.json(await correctTimesheet(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); } });
router.post('/payroll/periods', async (req, res) => { try { res.status(201).json(await openPayroll(req.user, req.body || {})); } catch (err) { send(res, err); } });
router.post('/payroll/periods/:id/compute', async (req, res) => { try { res.json(await computePayroll(req.user, req.params.id, { agentId: req.body?.agent_id, validatedOnly: Boolean(req.body?.validated_only) })); } catch (err) { send(res, err); } });
router.post('/payroll/periods/:id/close', async (req, res) => { try { res.json(await closePayroll(req.user, req.params.id)); } catch (err) { send(res, err); } });
router.post('/payroll/periods/:id/regularize', async (req, res) => { try { res.status(201).json(await regularizePayroll(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); } });
router.post('/payroll/periods/:id/export', async (req, res) => { try { res.json(await exportPayroll(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); } });
router.post('/costs', async (req, res) => { try { res.status(201).json(await estimateCost(req.user, req.body || {})); } catch (err) { send(res, err); } });

export default router;
