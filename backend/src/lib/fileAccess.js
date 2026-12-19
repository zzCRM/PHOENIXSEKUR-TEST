import { createReadStream, existsSync } from 'fs';
import { basename, join, normalize, resolve, sep } from 'path';
import { prisma, ENTITY_MODELS, getEntityDelegate, toApiRecord } from './prisma.js';
import { buildScope, canRead, findAgentFiche } from './access.js';
import { isSuperAdmin } from './superadmin.js';
import { ROLES_KIND } from '../../../shared/rolePermissions.js';
import { UPLOAD_DIR } from './upload.js';

const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

export function sanitizeUploadPath(rawPath) {
  const decoded = decodeURIComponent(String(rawPath || '')).replace(/\\/g, '/');
  const trimmed = decoded.replace(/^\/+/, '').replace(/^uploads\/+/, '');
  if (!trimmed || trimmed.includes('\0')) return null;
  const parts = trimmed.split('/').filter(Boolean);
  if (!parts.length || parts.length > 2) return null;
  if (parts.some((part) => part === '.' || part === '..' || !SAFE_SEGMENT.test(part))) return null;
  const storageKey = parts.join('/');
  const absolute = resolve(UPLOAD_DIR, storageKey);
  const root = resolve(UPLOAD_DIR) + sep;
  if (absolute !== resolve(UPLOAD_DIR) && !absolute.startsWith(root)) return null;
  return { storageKey, absolute, fileName: basename(storageKey) };
}

function jsonContainsUrl(value, urls) {
  if (value == null) return false;
  if (typeof value === 'string') return urls.has(value);
  if (Array.isArray(value)) return value.some((item) => jsonContainsUrl(item, urls));
  if (typeof value === 'object') return Object.values(value).some((item) => jsonContainsUrl(item, urls));
  return false;
}

export function uploadUrlsFor(storageKey) {
  const fileName = basename(storageKey);
  return new Set([
    `/uploads/${storageKey}`,
    `/uploads/${fileName}`,
    storageKey,
    fileName,
  ]);
}

async function loadScope(user) {
  if (!user || isSuperAdmin(user) || user.role === 'admin') {
    return { ficheAgent: null, ficheClient: null, siteIds: new Set(), roles: [] };
  }
  const companyId = user.companyId;
  const [agents, clients, sites, settings] = await Promise.all([
    getEntityDelegate('Agent').findMany({ where: { companyId } }),
    getEntityDelegate('Client').findMany({ where: { companyId } }),
    getEntityDelegate('Site').findMany({ where: { companyId } }),
    getEntityDelegate('CompanySettings').findMany({ where: { companyId } }),
  ]);
  const agentRecords = agents.map(toApiRecord);
  const scope = buildScope(user, {
    agents: agentRecords,
    clients: clients.map(toApiRecord),
    sites: sites.map(toApiRecord),
  });
  if (!scope.ficheAgent) scope.ficheAgent = findAgentFiche(user, agentRecords);
  const rolesRow = settings.map(toApiRecord).find((row) => row.kind === ROLES_KIND || String(row.id || '').startsWith('roles-acces-'));
  scope.roles = Array.isArray(rolesRow?.roles) ? rolesRow.roles : [];
  return scope;
}

export async function findFileReferences(storageKey) {
  const urls = uploadUrlsFor(storageKey);
  const hits = [];
  for (const entity of Object.keys(ENTITY_MODELS)) {
    const rows = await getEntityDelegate(entity).findMany();
    for (const row of rows) {
      const record = toApiRecord(row);
      if (jsonContainsUrl(record, urls) || jsonContainsUrl(row.data, urls)) {
        hits.push({ entity, record, companyId: row.companyId || record.company_id || null });
      }
    }
  }
  return hits;
}

export async function resolveStoredFile(storageKey) {
  const existing = await prisma.storedFile.findUnique({ where: { storageKey } });
  if (existing) return existing;

  const fileName = basename(storageKey);
  if (fileName !== storageKey) {
    const legacy = await prisma.storedFile.findUnique({ where: { storageKey: fileName } });
    if (legacy) return legacy;
  }

  const refs = await findFileReferences(storageKey);
  const companies = [...new Set(refs.map((hit) => hit.companyId).filter(Boolean))];
  if (companies.length === 1) {
    return {
      id: null,
      companyId: companies[0],
      storageKey,
      uploadedById: null,
      ownerStatus: 'referenced',
      references: refs,
    };
  }
  if (companies.length > 1) {
    return { id: null, companyId: null, storageKey, ownerStatus: 'ambiguous', references: refs };
  }
  return { id: null, companyId: null, storageKey, ownerStatus: 'unowned', references: refs };
}

export async function authorizeFileRead(user, stored, references) {
  if (!user) return { ok: false, status: 401, error: 'Authentication required' };
  if (!stored || stored.ownerStatus === 'unowned' || stored.ownerStatus === 'ambiguous' || !stored.companyId) {
    return { ok: false, status: 403, error: 'Fichier sans propriétaire identifié' };
  }
  if (!isSuperAdmin(user) && stored.companyId !== user.companyId) {
    return { ok: false, status: 403, error: 'Accès refusé' };
  }
  if (isSuperAdmin(user) || user.role === 'admin' || user.role === 'supervisor') {
    return { ok: true };
  }
  if (stored.uploadedById && (stored.uploadedById === user.sub || stored.uploadedById === user.id)) {
    return { ok: true };
  }
  const refs = references || stored.references || await findFileReferences(stored.storageKey);
  if (!refs.length) {
    return { ok: false, status: 403, error: 'Accès refusé' };
  }
  const scope = await loadScope(user);
  const allowed = refs.some((hit) => canRead(user, hit.entity, hit.record, scope));
  if (!allowed) return { ok: false, status: 403, error: 'Accès refusé' };
  return { ok: true };
}

export function sendStoredFile(res, absolutePath, mime) {
  if (!existsSync(absolutePath)) {
    return res.status(404).json({ error: 'Fichier introuvable' });
  }
  if (mime) res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  createReadStream(absolutePath).pipe(res);
}

export function diskPathFor(storageKey) {
  return join(UPLOAD_DIR, normalize(storageKey));
}
