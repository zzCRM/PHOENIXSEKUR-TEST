const TOKEN_KEY = 'phoenix_access_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('base44_access_token');
}

async function logbookFetch(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/logbook${path}`, {
    method,
    headers,
    credentials: 'include',
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const type = res.headers.get('content-type') || '';
  if (type.includes('sheet') || type.includes('pdf')) {
    if (!res.ok) throw new Error('Export refusé');
    return res.blob();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Main courante refusée');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export const logbookApi = {
  events(query = '') {
    return logbookFetch(`/events${query}`);
  },
  create(body) {
    return logbookFetch('/events', { method: 'POST', body });
  },
  correct(id, body) {
    return logbookFetch(`/events/${id}/correct`, { method: 'POST', body });
  },
  incidents() {
    return logbookFetch('/incidents');
  },
  openIncident(body) {
    return logbookFetch('/incidents', { method: 'POST', body });
  },
  assignIncident(id, body) {
    return logbookFetch(`/incidents/${id}/assign`, { method: 'POST', body });
  },
  incidentStatus(id, body) {
    return logbookFetch(`/incidents/${id}/status`, { method: 'POST', body });
  },
  instructions(query = '') {
    return logbookFetch(`/instructions${query}`);
  },
  createInstruction(body) {
    return logbookFetch('/instructions', { method: 'POST', body });
  },
  ackInstruction(id, body = {}) {
    return logbookFetch(`/instructions/${id}/ack`, { method: 'POST', body });
  },
  exportXlsx() {
    return logbookFetch('/export.xlsx');
  },
  exportPdf() {
    return logbookFetch('/export.pdf');
  },
};
