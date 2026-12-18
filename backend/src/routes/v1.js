import { Router } from 'express';
import { prisma, getEntityDelegate, toApiRecord } from '../lib/prisma.js';
import { authenticateApiKey, payrollLines } from '../lib/connectors.js';
import { mergeMainCourante } from '../../../shared/mainCouranteJournal.js';

const router = Router();
const SENSITIVE = ['iban', 'bic', 'numero_securite_sociale', 'groupe_sanguin', 'password', 'password_hash'];
const SITE_SECRETS = ['cles', 'alarmes', 'nfc_tag_id', 'checkpoints_service'];

async function load(entity, companyId) {
  const rows = await getEntityDelegate(entity).findMany({ where: { companyId } });
  return rows.map(toApiRecord);
}

function strip(record, extra = []) {
  const copy = { ...record };
  for (const key of [...SENSITIVE, ...extra]) delete copy[key];
  return copy;
}

function inRange(date, start, end) {
  if (!date) return false;
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
}

router.use(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const key = await authenticateApiKey(token);
  if (!key) return res.status(401).json({ error: 'Clé API refusée' });
  req.apiKey = key;
  res.on('finish', () => {
    prisma.apiCallLog.create({
      data: {
        companyId: key.companyId,
        keyPrefix: key.prefix,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
      },
    }).catch(() => {});
  });
  next();
});

function requireScope(scope) {
  return (req, res, next) => {
    if (!req.apiKey.scopes.includes(scope)) return res.status(403).json({ error: 'Droit insuffisant' });
    next();
  };
}

router.get('/sites', requireScope('sites'), async (req, res) => {
  const sites = await load('Site', req.apiKey.companyId);
  res.json({ data: sites.map((site) => strip(site, SITE_SECRETS)) });
});

router.get('/agents', requireScope('agents'), async (req, res) => {
  const agents = await load('Agent', req.apiKey.companyId);
  res.json({ data: agents.map((agent) => strip(agent)) });
});

router.get('/main-courante', requireScope('main_courante'), async (req, res) => {
  const companyId = req.apiKey.companyId;
  const [entries, prises, executions] = await Promise.all([
    load('MainCourante', companyId),
    load('PriseDeService', companyId),
    load('RondeExecution', companyId),
  ]);
  const start = req.query.start || '';
  const end = req.query.end || '';
  const journal = mergeMainCourante({ entries, prises, rondeExecs: executions })
    .filter((row) => !start && !end ? true : inRange(row.date, start, end));
  res.json({ data: journal });
});

router.get('/heures', requireScope('heures'), async (req, res) => {
  const prises = await load('PriseDeService', req.apiKey.companyId);
  res.json({ data: payrollLines(prises, { start: req.query.start, end: req.query.end }) });
});

router.get('/factures', requireScope('factures'), async (req, res) => {
  const invoices = await load('Invoice', req.apiKey.companyId);
  const start = req.query.start || '';
  const end = req.query.end || '';
  res.json({
    data: invoices
      .filter((row) => !start && !end ? true : inRange(row.date, start, end))
      .map((row) => strip(row)),
  });
});

router.get('/', (req, res) => {
  res.json({
    name: 'Phoenix Sekur API',
    version: '1',
    company_scoped: true,
    endpoints: ['/api/v1/sites', '/api/v1/agents', '/api/v1/main-courante', '/api/v1/heures', '/api/v1/factures'],
  });
});

export default router;
