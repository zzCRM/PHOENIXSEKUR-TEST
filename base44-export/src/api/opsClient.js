const TOKEN_KEY = 'phoenix_access_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('base44_access_token');
}

async function opsFetch(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/ops${path}`, {
    method,
    headers,
    credentials: 'include',
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const type = res.headers.get('content-type') || '';
  if (type.includes('pdf') || type.includes('spreadsheet')) {
    if (!res.ok) throw new Error('Export refusé');
    return res.blob();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Exploitation refusée');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export const opsApi = {
  overview: (query = '') => opsFetch(`/overview${query}`),
  portal: () => opsFetch('/portal'),
  present: () => opsFetch('/visits/present'),
  visits: () => opsFetch('/visits'),
  keys: () => opsFetch('/keys'),
  messages: () => opsFetch('/messages'),
  createVisitor: (body) => opsFetch('/visitors', { method: 'POST', body }),
  arrive: (id, body) => opsFetch(`/visits/${id}/arrive`, { method: 'POST', body }),
  depart: (id) => opsFetch(`/visits/${id}/depart`, { method: 'POST', body }),
  createKey: (body) => opsFetch('/keys', { method: 'POST', body }),
  loanKey: (id, body) => opsFetch(`/keys/${id}/loan`, { method: 'POST', body }),
  returnKey: (id, body) => opsFetch(`/keys/${id}/return`, { method: 'POST', body }),
  createHandover: (body) => opsFetch('/handovers', { method: 'POST', body }),
  createIntervention: (body) => opsFetch('/interventions', { method: 'POST', body }),
  createTask: (body) => opsFetch('/tasks', { method: 'POST', body }),
  sendMessage: (body) => opsFetch('/messages', { method: 'POST', body }),
  exportFile: (kind, format = 'pdf') => opsFetch(`/export/${kind}?format=${format}`),
};
