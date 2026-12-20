import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  ClockingError,
  correctService,
  currentService,
  decideDerogation,
  endPause,
  endService,
  requestDerogation,
  startPause,
  startService,
} from '../lib/clockingService.js';

const router = Router();
router.use(requireAuth);

function send(res, err) {
  if (err instanceof ClockingError) {
    return res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
  }
  console.error('Clocking error', err);
  return res.status(500).json({ error: err.message || 'Erreur de pointage' });
}

router.get('/current', async (req, res) => {
  try {
    res.json(await currentService(req.user));
  } catch (err) {
    send(res, err);
  }
});

router.post('/start', async (req, res) => {
  try {
    const result = await startService(req.user, req.body || {});
    res.status(result.confirmed ? 201 : 202).json(result);
  } catch (err) {
    send(res, err);
  }
});

router.post('/:id/pause/start', async (req, res) => {
  try {
    res.json(await startPause(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/:id/pause/end', async (req, res) => {
  try {
    res.json(await endPause(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/:id/end', async (req, res) => {
  try {
    res.json(await endService(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/:id/derogation', async (req, res) => {
  try {
    if (req.body?.decision) {
      return res.json(await decideDerogation(req.user, req.params.id, req.body || {}));
    }
    res.status(202).json(await requestDerogation(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/:id/correction', async (req, res) => {
  try {
    res.json(await correctService(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

export default router;
