import { createHash, randomBytes } from 'node:crypto';
import { prisma, generateId } from './prisma.js';

export const READ_SCOPES = ['sites', 'agents', 'main_courante', 'heures', 'factures'];

export const CATALOG = [
  {
    kind: 'sms',
    label: 'SMS',
    help: 'Alerte PTI envoyée aux numéros indiqués. Rien ne part tant que le service n’est pas branché.',
    providers: [{
      id: 'ovh',
      label: 'OVH SMS',
      fields: [
        { key: 'serviceName', label: 'Nom du service (sms-…)', secret: false },
        { key: 'applicationKey', label: 'Clé d’application', secret: false },
        { key: 'phones', label: 'Numéros destinataires, séparés par des virgules', secret: false },
        { key: 'applicationSecret', label: 'Secret d’application', secret: true },
        { key: 'consumerKey', label: 'Clé consommateur', secret: true },
      ],
    }],
  },
  {
    kind: 'paie',
    label: 'Paie',
    help: 'Le fichier des heures est toujours disponible. Le webhook l’envoie à Silae, PayFit, Sage, Cegid ou Lucca si vous le branchez.',
    providers: [{
      id: 'webhook',
      label: 'Webhook paie',
      fields: [
        { key: 'url', label: 'Adresse du webhook', secret: false },
        { key: 'token', label: 'Jeton', secret: true },
      ],
    }],
  },
  {
    kind: 'compta',
    label: 'Comptabilité',
    help: 'Lecture du compte Pennylane. Phoenix n’écrit rien dans la comptabilité.',
    providers: [{
      id: 'pennylane',
      label: 'Pennylane',
      fields: [{ key: 'token', label: 'Jeton API', secret: true }],
    }],
  },
  {
    kind: 'banque',
    label: 'Banque',
    help: 'Lecture seule du compte Qonto.',
    providers: [{
      id: 'qonto',
      label: 'Qonto',
      fields: [
        { key: 'login', label: 'Identifiant d’organisation', secret: false },
        { key: 'secretKey', label: 'Clé secrète', secret: true },
      ],
    }],
  },
  {
    kind: 'crm',
    label: 'CRM',
    help: 'Envoi d’un contact ou d’une société vers HubSpot.',
    providers: [{
      id: 'hubspot',
      label: 'HubSpot',
      fields: [{ key: 'token', label: 'Jeton privé', secret: true }],
    }],
  },
];

const byKind = Object.fromEntries(CATALOG.map((item) => [item.kind, item]));

export function hashApiKey(raw) {
  return createHash('sha256').update(raw).digest('hex');
}

export function createRawApiKey() {
  const raw = `psk_${randomBytes(24).toString('hex')}`;
  return { raw, prefix: raw.slice(0, 12), keyHash: hashApiKey(raw) };
}

export function publicConnector(row) {
  if (!row) return null;
  const secret = row.secret && typeof row.secret === 'object' ? row.secret : {};
  const filled = Object.keys(secret);
  return {
    kind: row.kind,
    provider: row.provider,
    enabled: row.enabled,
    config: row.config || {},
    secrets: filled,
    status: row.status,
    last_error: row.lastError || '',
    last_test_at: row.lastTestAt,
  };
}

export function connectorReady(kind, provider, config, secret) {
  const spec = byKind[kind]?.providers.find((item) => item.id === provider);
  if (!spec) return false;
  return spec.fields.every((field) => {
    const source = field.secret ? secret : config;
    return String(source?.[field.key] || '').trim().length > 0;
  });
}

export async function saveConnector(companyId, input) {
  const spec = byKind[input.kind];
  const provider = spec?.providers.find((item) => item.id === input.provider);
  if (!spec || !provider) {
    const error = new Error('Connecteur inconnu');
    error.status = 400;
    throw error;
  }
  const id = `connector-${companyId}-${input.kind}`;
  const existing = await prisma.connector.findUnique({ where: { id } });
  const previousSecret = existing?.secret && typeof existing.secret === 'object' ? existing.secret : {};
  const nextSecret = { ...previousSecret };
  for (const field of provider.fields.filter((item) => item.secret)) {
    if (String(input.secret?.[field.key] || '').trim()) nextSecret[field.key] = String(input.secret[field.key]).trim();
  }
  const config = {};
  for (const field of provider.fields.filter((item) => !item.secret)) {
    config[field.key] = String(input.config?.[field.key] || '').trim();
  }
  const ready = connectorReady(input.kind, provider.id, config, nextSecret);
  const data = {
    companyId,
    kind: input.kind,
    provider: provider.id,
    enabled: Boolean(input.enabled) && ready,
    config,
    secret: nextSecret,
    status: ready ? 'pret' : 'non_branche',
    lastError: ready ? null : 'Identifiants incomplets',
  };
  const row = await prisma.connector.upsert({
    where: { id },
    create: { id, ...data },
    update: data,
  });
  return publicConnector(row);
}

export async function listConnectors(companyId) {
  const rows = await prisma.connector.findMany({ where: { companyId } });
  return CATALOG.map((item) => {
    const saved = rows.find((row) => row.kind === item.kind);
    return { ...item, saved: publicConnector(saved) };
  });
}

export function ovhSignature({ applicationSecret, consumerKey, method, url, body = '', timestamp }) {
  const raw = [applicationSecret, consumerKey, method, url, body, timestamp].join('+');
  return `$1$${createHash('sha1').update(raw).digest('hex')}`;
}

async function ovhRequest({ config, secret, method, path, body }) {
  const url = `https://eu.api.ovh.com/1.0${path}`;
  const timeResponse = await fetch('https://eu.api.ovh.com/1.0/auth/time', { signal: AbortSignal.timeout(8000) });
  if (!timeResponse.ok) throw new Error('OVH injoignable');
  const timestamp = String(await timeResponse.text()).trim();
  const payload = body ? JSON.stringify(body) : '';
  const response = await fetch(url, {
    method,
    signal: AbortSignal.timeout(8000),
    headers: {
      'Content-Type': 'application/json',
      'X-Ovh-Application': config.applicationKey,
      'X-Ovh-Consumer': secret.consumerKey,
      'X-Ovh-Timestamp': timestamp,
      'X-Ovh-Signature': ovhSignature({
        applicationSecret: secret.applicationSecret,
        consumerKey: secret.consumerKey,
        method,
        url,
        body: payload,
        timestamp,
      }),
    },
    body: payload || undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(text.slice(0, 180) || `OVH ${response.status}`);
  return text;
}

export async function testConnector(companyId, kind) {
  const row = await prisma.connector.findUnique({ where: { id: `connector-${companyId}-${kind}` } });
  if (!row || !connectorReady(row.kind, row.provider, row.config || {}, row.secret || {})) {
    const error = new Error('Ce connecteur n’est pas branché');
    error.status = 400;
    throw error;
  }
  const config = row.config || {};
  const secret = row.secret || {};
  try {
    if (kind === 'sms') await ovhRequest({ config, secret, method: 'GET', path: '/sms/' });
    else if (kind === 'paie') {
      const response = await fetch(config.url, { method: 'POST', signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${secret.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ping: true }) });
      if (!response.ok) throw new Error(`Webhook ${response.status}`);
    } else if (kind === 'compta') {
      const response = await fetch('https://app.pennylane.com/api/external/v1/me', { signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${secret.token}` } });
      if (!response.ok) throw new Error(`Pennylane ${response.status}`);
    } else if (kind === 'banque') {
      const response = await fetch('https://thirdparty.qonto.com/v2/organization', { signal: AbortSignal.timeout(8000), headers: { Authorization: `${config.login}:${secret.secretKey}` } });
      if (!response.ok) throw new Error(`Qonto ${response.status}`);
    } else if (kind === 'crm') {
      const response = await fetch('https://api.hubapi.com/crm/v3/objects/contacts?limit=1', { signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${secret.token}` } });
      if (!response.ok) throw new Error(`HubSpot ${response.status}`);
    }
    await prisma.connector.update({ where: { id: row.id }, data: { status: 'pret', lastError: null, lastTestAt: new Date() } });
    return { ok: true, status: 'pret' };
  } catch (err) {
    await prisma.connector.update({ where: { id: row.id }, data: { status: 'erreur', lastError: err.message, lastTestAt: new Date() } });
    const error = new Error(err.message);
    error.status = 502;
    throw error;
  }
}

export async function sendPtiSms(companyId, alert) {
  let row;
  try {
    row = await prisma.connector.findUnique({ where: { id: `connector-${companyId}-sms` } });
  } catch {
    return { status: 'non_branche' };
  }
  if (!row?.enabled || !connectorReady(row.kind, row.provider, row.config || {}, row.secret || {})) return { status: 'non_branche' };
  const phones = String(row.config?.phones || '').split(',').map((item) => item.trim()).filter(Boolean);
  if (!phones.length) return { status: 'non_branche' };
  const map = alert.latitude != null ? ` https://www.openstreetmap.org/?mlat=${alert.latitude}&mlon=${alert.longitude}` : '';
  const message = `PTI ${alert.agent_name || ''} — ${alert.site_name || 'site'} — ${alert.message || alert.detail || 'alerte'} — ${alert.time || ''}${map}`.slice(0, 450);
  try {
    await ovhRequest({
      config: row.config,
      secret: row.secret,
      method: 'POST',
      path: `/sms/${encodeURIComponent(row.config.serviceName)}/jobs`,
      body: { message, receivers: phones, noStopClause: true },
    });
    return { status: 'envoye' };
  } catch (err) {
    return { status: 'erreur', error: err.message };
  }
}

export function toMinutes(value) {
  if (!value) return null;
  const [hour, minute] = String(value).split(':').map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;
  return hour * 60 + minute;
}

function nightMinutes(start, end) {
  if (start == null || end == null) return 0;
  const span = end >= start ? end - start : 24 * 60 - start + end;
  let night = 0;
  for (let offset = 0; offset < span; offset += 1) {
    const minute = (start + offset) % (24 * 60);
    if (minute >= 21 * 60 || minute < 6 * 60) night += 1;
  }
  return night;
}

export function payrollLines(prises, { start, end } = {}) {
  return (prises || []).filter((prise) => {
    if (!prise?.date || !prise.actual_start) return false;
    if (start && prise.date < start) return false;
    if (end && prise.date > end) return false;
    return true;
  }).map((prise) => {
    const startMin = toMinutes(prise.actual_start);
    const endMin = toMinutes(prise.actual_end);
    const minutes = startMin == null || endMin == null ? 0 : (endMin >= startMin ? endMin - startMin : 24 * 60 - startMin + endMin);
    const day = new Date(`${prise.date}T12:00:00Z`).getUTCDay();
    return {
      agent_id: prise.agent_id || '',
      agent_name: prise.agent_name || '',
      site_name: prise.site_name || '',
      date: prise.date,
      debut: prise.actual_start,
      fin: prise.actual_end || '',
      minutes,
      night_minutes: nightMinutes(startMin, endMin),
      sunday: day === 0,
    };
  });
}

export async function issueApiKey(companyId, name) {
  const { raw, prefix, keyHash } = createRawApiKey();
  const row = await prisma.apiKey.create({
    data: { id: generateId(), companyId, name: name || 'Clé API', prefix, keyHash, scopes: READ_SCOPES },
  });
  return { id: row.id, name: row.name, prefix, token: raw, scopes: row.scopes, created_at: row.createdAt };
}

export async function authenticateApiKey(raw) {
  if (!raw?.startsWith('psk_')) return null;
  const row = await prisma.apiKey.findFirst({ where: { keyHash: hashApiKey(raw), revokedAt: null } });
  if (!row) return null;
  await prisma.apiKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  return row;
}
