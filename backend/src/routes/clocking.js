import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  ClockingError,
  cancelPending,
  correctService,
  currentService,
  decideDerogation,
  endPause,
  endService,
  extendService,
  prepareChallenge,
  regularizeHistorical,
  requestDerogation,
  startPause,
  startService,
  closeServiceAdministratively,
} from '../lib/clockingService.js';
import { lastKnownPosition, recordGpsPoint } from '../lib/gpsTracking.js';
import { deactivateQrCredential, issueQrCredential, revokeQrCredential } from '../lib/proofQr.js';
import { validatePolygon } from '../lib/geo.js';
import { prisma } from '../lib/prisma.js';
import { randomUUID } from 'node:crypto';
import { resolveClockingPolicy, validateClockingPolicy } from '../lib/clockingPolicy.js';

const router = Router();
router.use(requireAuth);

function send(res, err) {
  if (err instanceof ClockingError) {
    return res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
  }
  console.error('Clocking error', err);
  return res.status(500).json({ error: err.message || 'Erreur de pointage' });
}

function requireStaff(user) {
  if (!['admin', 'supervisor', 'superadmin'].includes(user.role)) {
    throw new ClockingError('acces_refuse', 'Action réservée à un responsable.', 403);
  }
}

router.get('/current', async (req, res) => {
  try {
    res.json(await currentService(req.user));
  } catch (err) {
    send(res, err);
  }
});

router.post('/challenge', async (req, res) => {
  try {
    res.status(201).json(await prepareChallenge(req.user, req.body || {}));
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

router.post('/historical/:id/regularize', async (req, res) => {
  try {
    res.json(await regularizeHistorical(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/sites/:siteId/policy', async (req, res) => {
  try {
    requireStaff(req.user);
    const site = await prisma.site.findUnique({ where: { id: req.params.siteId } });
    if (!site || site.companyId !== req.user.companyId) throw new ClockingError('site_non_autorise', 'Site non autorisé.', 403);
    const payload = req.body?.payload || req.body || {};
    const resolved = resolveClockingPolicy({ site: site.data || {}, sitePolicy: payload });
    const validity = validateClockingPolicy(resolved);
    if (!validity.ok) throw new ClockingError('politique_invalide', validity.errors.join(' '), 400);
    const saved = await prisma.sitePolicy.upsert({
      where: { companyId_siteId: { companyId: req.user.companyId, siteId: site.id } },
      update: { payload },
      create: { id: randomUUID(), companyId: req.user.companyId, siteId: site.id, payload },
    });
    res.json({ id: saved.id, payload: saved.payload, resolved });
  } catch (err) {
    send(res, err);
  }
});

router.post('/sites/:siteId/geofence', async (req, res) => {
  try {
    requireStaff(req.user);
    const site = await prisma.site.findUnique({ where: { id: req.params.siteId } });
    if (!site || site.companyId !== req.user.companyId) throw new ClockingError('site_non_autorise', 'Site non autorisé.', 403);
    const kind = req.body?.kind === 'polygon' ? 'polygon' : 'circle';
    let polygon = null;
    if (kind === 'polygon') {
      const valid = validatePolygon(req.body?.polygon || []);
      if (!valid.ok) throw new ClockingError(valid.code, valid.reason, 400);
      polygon = valid.points;
    }
    if (kind === 'circle' && (req.body?.center_lat == null || req.body?.center_lng == null || !req.body?.radius_m)) {
      throw new ClockingError('perimetre_invalide', 'Un cercle exige un centre et un rayon. Aucune coordonnée n’est inventée.', 400);
    }
    const saved = await prisma.$transaction(async (tx) => {
      const existing = await tx.siteGeofence.findUnique({
        where: { companyId_siteId: { companyId: req.user.companyId, siteId: site.id } },
      });
      const version = (existing?.version || 0) + 1;
      const row = await tx.siteGeofence.upsert({
        where: { companyId_siteId: { companyId: req.user.companyId, siteId: site.id } },
        update: {
          kind,
          centerLat: req.body.center_lat ?? null,
          centerLng: req.body.center_lng ?? null,
          radiusM: req.body.radius_m ?? null,
          polygon,
          version,
          updatedBy: req.user.sub,
          updatedAt: new Date(),
        },
        create: {
          id: randomUUID(),
          companyId: req.user.companyId,
          siteId: site.id,
          kind,
          centerLat: req.body.center_lat ?? null,
          centerLng: req.body.center_lng ?? null,
          radiusM: req.body.radius_m ?? null,
          polygon,
          version,
          updatedBy: req.user.sub,
        },
      });
      await tx.siteGeofenceHistory.create({
        data: {
          id: randomUUID(),
          companyId: req.user.companyId,
          siteId: site.id,
          version,
          snapshot: row,
          changedBy: req.user.sub,
        },
      });
      return row;
    });
    res.json(saved);
  } catch (err) {
    send(res, err);
  }
});

router.post('/sites/:siteId/qr', async (req, res) => {
  try {
    requireStaff(req.user);
    const site = await prisma.site.findUnique({ where: { id: req.params.siteId } });
    if (!site || site.companyId !== req.user.companyId) throw new ClockingError('site_non_autorise', 'Site non autorisé.', 403);
    const issued = await issueQrCredential({
      companyId: req.user.companyId,
      siteId: site.id,
      postId: req.body?.post_id,
      kind: req.body?.kind,
      createdBy: req.user.sub,
      ttlSeconds: req.body?.ttl_seconds,
    });
    res.status(201).json(issued);
  } catch (err) {
    send(res, err);
  }
});

router.post('/qr/:id/revoke', async (req, res) => {
  try {
    requireStaff(req.user);
    const revoked = await revokeQrCredential(req.user.companyId, req.params.id);
    if (!revoked) throw new ClockingError('qr_introuvable', 'QR introuvable.', 404);
    res.json({ id: revoked.id, status: revoked.status });
  } catch (err) {
    send(res, err);
  }
});

router.post('/qr/:id/deactivate', async (req, res) => {
  try {
    requireStaff(req.user);
    const deactivated = await deactivateQrCredential(req.user.companyId, req.params.id);
    if (!deactivated) throw new ClockingError('qr_introuvable', 'QR introuvable.', 404);
    res.json({ id: deactivated.id, status: deactivated.status });
  } catch (err) {
    send(res, err);
  }
});

router.get('/posts', async (req, res) => {
  try {
    requireStaff(req.user);
    const posts = await prisma.securityPost.findMany({
      where: { companyId: req.user.companyId },
      orderBy: { id: 'asc' },
    });
    res.json(posts.map((post) => ({
      id: post.id,
      site_id: post.siteId,
      name: post.name,
    })));
  } catch (err) {
    send(res, err);
  }
});

router.post('/posts/:postId/policy', async (req, res) => {
  try {
    requireStaff(req.user);
    const post = await prisma.securityPost.findUnique({ where: { id: req.params.postId } });
    if (!post || post.companyId !== req.user.companyId) throw new ClockingError('poste_non_autorise', 'Poste non autorisé.', 403);
    const payload = req.body?.payload || req.body || {};
    const site = post.siteId ? await prisma.site.findUnique({ where: { id: post.siteId } }) : null;
    const sitePolicy = post.siteId
      ? await prisma.sitePolicy.findUnique({ where: { companyId_siteId: { companyId: req.user.companyId, siteId: post.siteId } } })
      : null;
    const resolved = resolveClockingPolicy({
      site: site?.data || {},
      sitePolicy: sitePolicy?.payload || {},
      postPolicy: payload,
    });
    const validity = validateClockingPolicy(resolved);
    if (!validity.ok) throw new ClockingError('politique_invalide', validity.errors.join(' '), 400);
    const saved = await prisma.postPolicy.upsert({
      where: { companyId_postId: { companyId: req.user.companyId, postId: post.id } },
      update: { payload },
      create: { id: randomUUID(), companyId: req.user.companyId, postId: post.id, payload },
    });
    res.json({ id: saved.id, payload: saved.payload, resolved });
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

router.post('/:id/extend', async (req, res) => {
  try {
    res.json(await extendService(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/:id/cancel', async (req, res) => {
  try {
    res.json(await cancelPending(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/:id/admin-close', async (req, res) => {
  try {
    res.json(await closeServiceAdministratively(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.post('/:id/positions', async (req, res) => {
  try {
    res.status(201).json(await recordGpsPoint(req.user, req.params.id, req.body || {}));
  } catch (err) {
    send(res, err);
  }
});

router.get('/:id/positions/last', async (req, res) => {
  try {
    res.json(await lastKnownPosition(req.user, req.params.id));
  } catch (err) {
    send(res, err);
  }
});

export default router;
