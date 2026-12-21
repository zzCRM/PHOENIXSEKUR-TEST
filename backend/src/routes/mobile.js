import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  MobileError,
  mobileBootstrap,
  mobileLogin,
  mobileLogout,
  mobileRefresh,
  recordPushReceipt,
  registerPush,
  revokeMobileAccess,
  revokePush,
} from '../lib/mobileService.js';
import { ClockingError } from '../lib/clockingService.js';
import { recordDeviceHeartbeat } from '../lib/deviceHeartbeat.js';
import { endProtection, receiveDistress, recordDeviceState, startProtection } from '../lib/ptiEngine.js';
import { PtiError } from '../lib/ptiEngine.js';
import { mobileOpsBootstrap, syncOffline } from '../lib/opsEngine.js';
import { OpsError } from '../lib/opsState.js';
import { confirmVacation, consultPlanning, mobileHrBootstrap, requestLeave, answerReplacement, recordAvailability } from '../lib/hrEngine.js';
import { HrError } from '../lib/hrState.js';

const router = Router();

function send(res, err) {
  if (err instanceof MobileError || err instanceof ClockingError || err instanceof PtiError || err instanceof OpsError || err instanceof HrError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  console.error('Mobile error', err);
  return res.status(500).json({ error: err.message || 'Erreur mobile' });
}

router.post('/login', async (req, res) => {
  try {
    res.json(await mobileLogin(req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.use(requireAuth);

router.post('/refresh', async (req, res) => {
  try {
    res.json(await mobileRefresh(req.user));
  } catch (err) {
    send(res, err);
  }
});

router.post('/heartbeat', async (req, res) => {
  try {
    res.status(201).json(await recordDeviceHeartbeat(req.user, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/logout', async (req, res) => {
  try {
    res.json(await mobileLogout(req.user));
  } catch (err) {
    send(res, err);
  }
});

router.get('/bootstrap', async (req, res) => {
  try {
    res.json(await mobileBootstrap(req.user));
  } catch (err) {
    send(res, err);
  }
});

router.post('/revoke', async (req, res) => {
  try {
    res.json(await revokeMobileAccess(req.user, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/push/register', async (req, res) => {
  try {
    res.status(201).json(await registerPush(req.user, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/push/:id/revoke', async (req, res) => {
  try {
    res.json(await revokePush(req.user, req.params.id));
  } catch (err) {
    send(res, err);
  }
});

router.post('/pti/sos', async (req, res) => {
  try {
    res.status(201).json(await receiveDistress(req.user, { ...(req.body || {}), type: 'sos' }));
  } catch (err) {
    send(res, err);
  }
});

router.post('/pti/protection/start', async (req, res) => {
  try {
    res.status(201).json(await startProtection(req.user, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/pti/protection/end', async (req, res) => {
  try {
    res.json(await endProtection(req.user, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/pti/device', async (req, res) => {
  try {
    res.status(201).json(await recordDeviceState(req.user, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.get('/ops', async (req, res) => {
  try {
    res.json(await mobileOpsBootstrap(req.user));
  } catch (err) {
    send(res, err);
  }
});

router.post('/ops/sync', async (req, res) => {
  try {
    res.json(await syncOffline(req.user, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.get('/hr', async (req, res) => {
  try {
    res.json(await mobileHrBootstrap(req.user));
  } catch (err) {
    send(res, err);
  }
});

router.post('/hr/leaves', async (req, res) => {
  try {
    res.status(201).json(await requestLeave(req.user, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/hr/vacations/:id/confirm', async (req, res) => {
  try {
    res.json(await confirmVacation(req.user, req.params.id));
  } catch (err) {
    send(res, err);
  }
});

router.post('/hr/publications/:id/consult', async (req, res) => {
  try {
    res.json(await consultPlanning(req.user, req.params.id));
  } catch (err) {
    send(res, err);
  }
});

router.post('/hr/replacements/:id/answer', async (req, res) => {
  try {
    res.json(await answerReplacement(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/hr/unavailability', async (req, res) => {
  try {
    res.status(201).json(await recordAvailability(req.user, { ...(req.body || {}), kind: 'indisponible' }));
  } catch (err) {
    send(res, err);
  }
});

router.post('/push/receipt', async (req, res) => {
  try {
    res.status(201).json(await recordPushReceipt(req.user, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

export default router;
