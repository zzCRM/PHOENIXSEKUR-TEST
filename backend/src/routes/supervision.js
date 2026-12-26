import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  AlertError,
  assignAlert,
  commentAlert,
  getAlert,
  listAlerts,
  transitionAlert,
} from '../lib/alertService.js';
import { saveSupervisionPolicy, supervisionMap, supervisionOverview } from '../lib/supervisionCenter.js';
import { supervisionRounds } from '../lib/supervisionRounds.js';
import { listOnCall, upsertOnCall } from '../lib/onCallService.js';
import { escalateAlertManually } from '../lib/escalationService.js';
import { buildSupervisionReport, scheduleSupervisionReport } from '../lib/supervisionReports.js';
import { createRandomRoundPlan } from '../lib/randomRoundPlanner.js';
import { workerHealth, runWorkerOnce } from '../lib/workerEngine.js';
import { describePtiBridge } from '../lib/ptiBridge.js';
import { detectCompany } from '../lib/supervisionDetect.js';
import { markConsulted } from '../lib/notificationService.js';
import { prisma } from '../lib/prisma.js';

const router = Router();
router.use(requireAuth);

function send(res, err) {
  if (err instanceof AlertError || err.status) {
    return res.status(err.status || 400).json({ error: err.message, code: err.code });
  }
  console.error('Supervision error', err);
  return res.status(500).json({ error: err.message || 'Erreur de supervision' });
}

router.get('/overview', async (req, res) => {
  try { res.json(await supervisionOverview(req.user, req.query || {})); } catch (err) { send(res, err); }
});

router.get('/map', async (req, res) => {
  try { res.json(await supervisionMap(req.user, req.query || {})); } catch (err) { send(res, err); }
});

router.get('/rounds', async (req, res) => {
  try { res.json(await supervisionRounds(req.user, req.query || {})); } catch (err) { send(res, err); }
});

router.get('/alerts', async (req, res) => {
  try { res.json(await listAlerts(req.user, req.query || {})); } catch (err) { send(res, err); }
});

router.get('/alerts/:id', async (req, res) => {
  try { res.json(await getAlert(req.user, req.params.id)); } catch (err) { send(res, err); }
});

router.post('/alerts/:id/ack', async (req, res) => {
  try { res.json(await transitionAlert(req.user, req.params.id, 'acquittee', req.body || {})); } catch (err) { send(res, err); }
});

router.post('/alerts/:id/assign', async (req, res) => {
  try { res.json(await assignAlert(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});

router.post('/alerts/:id/comment', async (req, res) => {
  try { res.status(201).json(await commentAlert(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});

router.post('/alerts/:id/progress', async (req, res) => {
  try { res.json(await transitionAlert(req.user, req.params.id, 'en_cours', req.body || {})); } catch (err) { send(res, err); }
});

router.post('/alerts/:id/escalate', async (req, res) => {
  try { res.json(await escalateAlertManually(req.user, req.params.id, req.body || {})); } catch (err) { send(res, err); }
});

router.post('/alerts/:id/resolve', async (req, res) => {
  try { res.json(await transitionAlert(req.user, req.params.id, 'resolue', req.body || {})); } catch (err) { send(res, err); }
});

router.post('/alerts/:id/close', async (req, res) => {
  try { res.json(await transitionAlert(req.user, req.params.id, 'cloturee', req.body || {})); } catch (err) { send(res, err); }
});

router.post('/alerts/:id/cancel', async (req, res) => {
  try { res.json(await transitionAlert(req.user, req.params.id, 'annulee', req.body || {})); } catch (err) { send(res, err); }
});

router.post('/policies', async (req, res) => {
  try { res.status(201).json(await saveSupervisionPolicy(req.user, req.body || {})); } catch (err) { send(res, err); }
});

router.get('/on-call', async (req, res) => {
  try { res.json(await listOnCall(req.user, req.query || {})); } catch (err) { send(res, err); }
});

router.post('/on-call', async (req, res) => {
  try { res.status(201).json(await upsertOnCall(req.user, req.body || {})); } catch (err) { send(res, err); }
});

router.get('/reports/:kind', async (req, res) => {
  try {
    const file = await buildSupervisionReport(req.user, { kind: req.params.kind, format: req.query.format || 'xlsx' });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (err) { send(res, err); }
});

router.post('/reports/schedule', async (req, res) => {
  try { res.status(201).json(await scheduleSupervisionReport(req.user, req.body || {})); } catch (err) { send(res, err); }
});

router.post('/random-rounds', async (req, res) => {
  try { res.status(201).json(await createRandomRoundPlan(req.user, req.body || {})); } catch (err) { send(res, err); }
});

router.get('/worker', async (req, res) => {
  try { res.json(await workerHealth()); } catch (err) { send(res, err); }
});

router.post('/worker/run', async (req, res) => {
  try {
    if (!['admin', 'superadmin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Exécution manuelle réservée à un administrateur.', code: 'acces_refuse' });
    }
    res.json(await runWorkerOnce(`manual-${req.user.sub}`));
  } catch (err) { send(res, err); }
});

router.post('/detect', async (req, res) => {
  try {
    if (!['admin', 'superadmin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Détection manuelle réservée à un administrateur.', code: 'acces_refuse' });
    }
    res.json(await detectCompany(req.user.companyId));
  } catch (err) { send(res, err); }
});

router.get('/notifications', async (req, res) => {
  try {
    if (!['admin', 'supervisor', 'superadmin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Accès refusé.', code: 'acces_refuse' });
    }
    res.json(await prisma.notificationDelivery.findMany({
      where: { companyId: req.user.companyId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }));
  } catch (err) { send(res, err); }
});

router.post('/notifications/:id/consulted', async (req, res) => {
  try { res.json(await markConsulted(req.user, req.params.id)); } catch (err) { send(res, err); }
});

router.get('/pti-bridge', async (req, res) => {
  res.json(describePtiBridge());
});

export default router;
