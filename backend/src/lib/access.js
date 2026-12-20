import { blockedByPermissions, outsidePerimetre, resolveEffective } from '../../../shared/rolePermissions.js';

const STAFF = new Set(['admin', 'supervisor']);
const AGENT_ROLES = new Set(['agent', 'user', 'collaborateur']);
const SENSITIVE = ['iban', 'bic', 'numero_securite_sociale', 'groupe_sanguin'];
const SITE_SECRETS = ['cles', 'alarmes', 'nfc_tag_id', 'checkpoints_service'];
const AGENT_WRITE = new Set(['MainCourante', 'Demande', 'RondeExecution', 'Geolocation']);

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

export function isSuperAdminRole(user) {
  return user?.role === 'superadmin';
}

export function isStaffRole(user) {
  return isSuperAdminRole(user) || STAFF.has(user?.role);
}

export function isAgentRole(user) {
  return AGENT_ROLES.has(user?.role);
}

export function canAssignRole(actor, role) {
  if (!actor?.role || !role) return false;
  if (role === 'superadmin') return false;
  if (actor.role === 'supervisor') return false;
  if (actor.role === 'admin') return role === 'user' || role === 'agent' || role === 'client';
  if (actor.role === 'superadmin') return role === 'admin' || role === 'supervisor' || role === 'user' || role === 'agent' || role === 'client';
  return false;
}

function emailOf(user) {
  return String(user?.email || '').toLowerCase();
}

export function findAgentFiche(user, agents) {
  const list = agents || [];
  const byUser = list.filter((agent) => agent.user_id && (agent.user_id === user?.id || agent.user_id === user?.sub));
  if (byUser.length === 1) return byUser[0];
  if (byUser.length > 1) return null;
  const email = emailOf(user);
  const byEmail = list.filter((agent) => (
    String(agent.email || '').toLowerCase() === email
    && (!agent.user_id || agent.user_id === user?.id || agent.user_id === user?.sub)
  ));
  return byEmail.length === 1 ? byEmail[0] : null;
}

export function findClientFiche(user, clients) {
  const email = emailOf(user);
  return (clients || []).find((client) => {
    if (client.user_id && client.user_id === user?.id) return true;
    if (String(client.email || '').toLowerCase() === email) return true;
    return (client.comptes_clients || []).some((account) => String(account.email || '').toLowerCase() === email);
  }) || null;
}

export function buildScope(user, { agents = [], clients = [], sites = [] } = {}) {
  const ficheAgent = findAgentFiche(user, agents);
  const ficheClient = findClientFiche(user, clients);
  const siteIds = new Set();
  if (ficheAgent) {
    for (const site of sites) {
      const ids = site.agent_ids || [];
      if (ids.includes(ficheAgent.id) || ids.includes(user?.id)) siteIds.add(site.id);
    }
  }
  if (ficheClient) {
    const allowed = ficheClient.portal_perms?.sites_accessibles;
    const restricted = Array.isArray(allowed) && allowed.length > 0;
    for (const site of sites) {
      if (site.client_id !== ficheClient.id) continue;
      if (restricted && !allowed.includes(site.id)) continue;
      siteIds.add(site.id);
    }
  }
  return { ficheAgent, ficheClient, siteIds };
}

function ownAgent(record, user, scope) {
  const ids = new Set([user?.id, scope.ficheAgent?.id].filter(Boolean));
  if (ids.has(record.agent_id) || ids.has(record.id) || ids.has(record.target_id)) return true;
  return (record.agent_ids || []).some((id) => ids.has(id));
}

function onAgentSite(record, scope) {
  return Boolean(record.site_id) && scope.siteIds.has(record.site_id);
}

export function isPtiConfigRecord(entity, record) {
  if (entity !== 'CompanySettings' || !record) return false;
  if (record.kind === 'pti_config') return true;
  return typeof record.id === 'string' && record.id.startsWith('pti-config-');
}

export function isRolesConfigRecord(entity, record) {
  if (entity !== 'CompanySettings' || !record) return false;
  if (record.kind === 'roles_acces') return true;
  return typeof record.id === 'string' && record.id.startsWith('roles-acces-');
}

function hasExplicitGrant(scope, key) {
  const fiche = scope?.ficheAgent;
  const roleIds = Array.isArray(fiche?.role_ids) ? fiche.role_ids : [];
  if (!fiche || !roleIds.length) return false;
  return resolveEffective(fiche, scope.roles || []).grants[key] === true;
}

function sensitiveReadAllowed(user, entity, scope) {
  if (isSuperAdminRole(user) || user.role === 'admin') return true;
  if (entity === 'Geolocation') {
    if (isAgentRole(user)) return true;
    return user.role === 'supervisor' && hasExplicitGrant(scope, 'gps.consulter');
  }
  if (entity === 'FicheDePaie' || entity === 'Agent') {
    if (isAgentRole(user)) return true;
    if (user.role === 'supervisor') return hasExplicitGrant(scope, entity === 'FicheDePaie' ? 'prepaie.consulter' : 'rh.consulter') || hasExplicitGrant(scope, 'collaborateurs.consulter');
    return true;
  }
  return true;
}

export function canRead(user, entity, record, scope = { siteIds: new Set() }) {
  if (!user || !record) return false;
  if (!isSuperAdminRole(user) && record.company_id !== user.companyId) return false;
  if (isAgentRole(user) && !scope.ficheAgent) return false;
  if (user.role === 'supervisor' && !scope.ficheAgent) return false;
  if (isRolesConfigRecord(entity, record) && user.role !== 'admin' && !isSuperAdminRole(user) && user.role !== 'supervisor') return false;
  if (blockedByPermissions(user, entity, 'read', scope) || outsidePerimetre(user, record, scope)) return false;
  if (!sensitiveReadAllowed(user, entity, scope)) return false;
  if (isSuperAdminRole(user) || user.role === 'admin' || user.role === 'supervisor') return true;
  if (isAgentRole(user)) {
    if (entity === 'Agent') return record.id === scope.ficheAgent?.id;
    if (entity === 'CompanySettings') return !isPtiConfigRecord(entity, record) && !isRolesConfigRecord(entity, record);
    if (entity === 'Site') return scope.siteIds.has(record.id) || ownAgent(record, user, scope);
    if (entity === 'Mission' || entity === 'PriseDeService' || entity === 'FicheDePaie' || entity === 'RondeExecution' || entity === 'Geolocation' || entity === 'Conge') {
      return ownAgent(record, user, scope);
    }
    if (entity === 'Ronde' || entity === 'Pointeau' || entity === 'MainCourante' || entity === 'CahierConsignes' || entity === 'BonIntervention' || entity === 'PostePlanning') {
      return onAgentSite(record, scope);
    }
    if (entity === 'Document') {
      if (record.target_type === 'tous') return true;
      return record.target_type === 'agent' && (record.target_id === user.id || record.target_id === scope.ficheAgent?.id);
    }
    if (entity === 'Demande') return record.from_type === 'agent' && (record.from_id === user.id || record.from_id === scope.ficheAgent?.id);
    return false;
  }
  if (user.role === 'client') {
    const clientId = scope.ficheClient?.id;
    if (!clientId) return false;
    if (entity === 'Client') return record.id === clientId;
    if (entity === 'CompanySettings') return !isPtiConfigRecord(entity, record) && !isRolesConfigRecord(entity, record);
    if (entity === 'Site') return scope.siteIds.has(record.id);
    if (entity === 'Mission' || entity === 'MainCourante' || entity === 'Ronde' || entity === 'BonIntervention') return onAgentSite(record, scope);
    if (entity === 'Invoice') return record.client_id === clientId;
    if (entity === 'Document') {
      if (record.target_id && record.target_id !== clientId) return false;
      return record.target_type === 'tous' || record.target_type === 'client';
    }
    if (entity === 'Demande') return record.from_type === 'client' && record.from_id === user.id;
    return false;
  }
  return false;
}

export function canWrite(user, entity, record, operation, scope = { siteIds: new Set() }) {
  if (!canRead(user, entity, record, scope) && operation === 'create') {
    if (!user || (!isSuperAdminRole(user) && record.company_id !== user.companyId)) return false;
  } else if (!user) return false;
  if (isAgentRole(user) && !scope.ficheAgent) return false;
  if (user.role === 'supervisor' && !scope.ficheAgent) return false;
  if (!isSuperAdminRole(user) && record.company_id !== user.companyId) return false;
  if (entity === 'MainCourante' && (operation === 'update' || operation === 'delete')) return false;
  if (entity === 'PriseDeService' && (operation === 'create' || operation === 'update' || operation === 'delete')) return false;
  if (isPtiConfigRecord(entity, record) && user.role !== 'admin' && !isSuperAdminRole(user)) return false;
  if (isRolesConfigRecord(entity, record) && user.role !== 'admin' && !isSuperAdminRole(user)) return false;
  if (blockedByPermissions(user, entity, operation, scope) || outsidePerimetre(user, record, scope)) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'supervisor') return operation !== 'delete' && entity !== 'Invoice' && entity !== 'FicheDePaie' && entity !== 'User';
  if (isAgentRole(user)) {
    if (operation === 'delete') return false;
    if (entity === 'MainCourante') {
      return operation === 'create' && canRead(user, entity, record, scope);
    }
    if (entity === 'Alerte') {
      return operation === 'create' && ownAgent(record, user, scope) && (!record.site_id || scope.siteIds.has(record.site_id));
    }
    if (!AGENT_WRITE.has(entity)) return false;
    return canRead(user, entity, record, scope);
  }
  if (user.role === 'client') {
    return operation === 'create' && entity === 'Demande' && record.from_type === 'client' && record.from_id === user.id;
  }
  if (isSuperAdminRole(user)) return true;
  return false;
}

export function presentRecord(user, entity, record) {
  if (!record) return record;
  const copy = { ...record };
  if (user?.role !== 'admin' && user?.role !== 'superadmin') {
    for (const key of SENSITIVE) delete copy[key];
  }
  if (user?.role === 'client' && entity === 'Site') {
    for (const key of SITE_SECRETS) delete copy[key];
  }
  return copy;
}

export function reportCompanyId(user, requested) {
  if (!user) return null;
  if (user.role === 'superadmin') return requested || null;
  if (user.role !== 'admin') return null;
  if (requested && requested !== user.companyId) return null;
  return user.companyId || null;
}
