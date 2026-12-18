import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { isSuperAdmin } from '../lib/superadmin.js';
import {
  CATALOG,
  issueApiKey,
  listConnectors,
  saveConnector,
  testConnector,
} from '../lib/connectors.js';

const router = Router();
router.use(requireAuth);

function canManage(user) {
  return user?.role === 'admin' || isSuperAdmin(user);
}

function companyOf(req) {
  if (isSuperAdmin(req.user) && req.query.company_id) return req.query.company_id;
  return req.user.companyId;
}

router.use((req, res, next) => {
  if (!canManage(req.user)) return res.status(403).json({ error: 'Réservé à l’administrateur' });
  if (!companyOf(req)) return res.status(400).json({ error: 'Société requise' });
  next();
});

router.get('/catalog', (_req, res) => {
  res.json({ connectors: CATALOG });
});

router.get('/', async (req, res) => {
  res.json({ connectors: await listConnectors(companyOf(req)) });
});

router.get('/keys/list', async (req, res) => {
  const rows = await prisma.apiKey.findMany({
    where: { companyId: companyOf(req) },
    orderBy: { createdAt: 'desc' },
  });
  res.json({
    keys: rows.map((row) => ({
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      scopes: row.scopes,
      revoked_at: row.revokedAt,
      last_used_at: row.lastUsedAt,
      created_at: row.createdAt,
    })),
  });
});

router.post('/keys', async (req, res) => {
  const created = await issueApiKey(companyOf(req), String(req.body?.name || 'Clé API').slice(0, 80));
  res.status(201).json(created);
});

router.delete('/keys/:id', async (req, res) => {
  const row = await prisma.apiKey.findUnique({ where: { id: req.params.id } });
  if (!row || row.companyId !== companyOf(req)) return res.status(404).json({ error: 'Clé introuvable' });
  await prisma.apiKey.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
  res.json({ ok: true });
});

router.put('/:kind', async (req, res) => {
  try {
    const saved = await saveConnector(companyOf(req), { ...req.body, kind: req.params.kind });
    res.json(saved);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.post('/:kind/test', async (req, res) => {
  try {
    res.json(await testConnector(companyOf(req), req.params.kind));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

export default router;
