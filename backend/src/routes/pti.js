import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import {
  actOnPtiAlert,
  applyPtiDue,
  getEffectivePti,
  getPtiConfig,
  listPtiAlerts,
  savePtiConfig,
  submitPtiAlert,
} from '../lib/ptiService.js';
import {
  cancelPreAlert,
  confirmCheckIn,
  endProtection,
  inventoryLegacyPti,
  openPreAlert,
  receiveDistress,
  recordDeviceState,
  savePtiPolicyRecord,
  startProtection,
  startTestSession,
} from '../lib/ptiEngine.js';
import { ptiAlertDetail, ptiHealth, ptiInventory, ptiOverview } from '../lib/ptiCenter.js';
import { buildPtiInterventionReport } from '../lib/ptiReports.js';
import { detectFall, detectImmobility, detectVerticalityLoss, SENSOR_LIMITS } from '../lib/ptiSensors.js';

const router = Router();
router.use(requireAuth);

function sendError(res, err) {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Erreur PTI' : err.message, code: err.code || undefined });
}

router.get('/ping', (_req, res) => {
  res.json({ ok: true, server_time: new Date().toISOString(), certified: false });
});

router.get('/config', async (req, res) => {
  try {
    res.json(await getPtiConfig(prisma, req.user));
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/config', async (req, res) => {
  try {
    res.json(await savePtiConfig(prisma, req.user, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/policy', async (req, res) => {
  try {
    res.json(await savePtiPolicyRecord(req.user, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/effective', async (req, res) => {
  try {
    res.json(await getEffectivePti(prisma, req.user, {
      agent_id: req.query.agent_id,
      site_id: req.query.site_id,
      mission_id: req.query.mission_id,
      site_radius: req.query.site_radius,
    }));
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/alerts', async (req, res) => {
  try {
    res.json(await listPtiAlerts(prisma, req.user, { tests: req.query.tests === '1' }));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/alerts', async (req, res) => {
  try {
    res.status(201).json(await submitPtiAlert(prisma, req.user, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/sos', async (req, res) => {
  try {
    res.status(201).json(await receiveDistress(req.user, { ...(req.body || {}), type: 'sos' }));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/alerts/due', async (req, res) => {
  try {
    res.json({ updated: await applyPtiDue(prisma, req.user) });
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/alerts/:id', async (req, res) => {
  try {
    res.json(await actOnPtiAlert(prisma, req.user, req.params.id, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/alerts/:id/detail', async (req, res) => {
  try {
    res.json(await ptiAlertDetail(req.user, req.params.id));
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/alerts/:id/report', async (req, res) => {
  try {
    const report = await buildPtiInterventionReport(req.user, req.params.id);
    res.setHeader('Content-Type', report.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
    res.send(report.buffer);
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/protection/start', async (req, res) => {
  try {
    res.status(201).json(await startProtection(req.user, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/protection/end', async (req, res) => {
  try {
    res.json(await endProtection(req.user, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/device', async (req, res) => {
  try {
    res.status(201).json(await recordDeviceState(req.user, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/pre-alerts', async (req, res) => {
  try {
    res.status(201).json(await openPreAlert(req.user, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/pre-alerts/:id/cancel', async (req, res) => {
  try {
    res.json(await cancelPreAlert(req.user, req.params.id, req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/check-ins/:id/confirm', async (req, res) => {
  try {
    res.json(await confirmCheckIn(req.user, req.params.id));
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/overview', async (req, res) => {
  try {
    res.json(await ptiOverview(req.user));
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/inventory', async (req, res) => {
  try {
    res.json(await ptiInventory(req.user));
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/legacy', async (req, res) => {
  try {
    res.json(await inventoryLegacyPti(req.user.companyId));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/test-sessions', async (req, res) => {
  try {
    res.status(201).json(await startTestSession(req.user));
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/sensors/evaluate', async (req, res) => {
  try {
    const samples = req.body?.samples || [];
    res.json({
      fall: detectFall(samples),
      immobility: detectImmobility(samples),
      verticality: detectVerticalityLoss(samples),
      limits: SENSOR_LIMITS,
      validated: false,
    });
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/health', async (_req, res) => {
  try {
    res.json(await ptiHealth());
  } catch (err) {
    sendError(res, err);
  }
});

export default router;
