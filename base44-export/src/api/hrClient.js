const TOKEN_KEY = 'phoenix_access_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('base44_access_token');
}

async function hrFetch(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/hr${path}`, {
    method,
    headers,
    credentials: 'include',
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Planning RH refusé');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export const hrApi = {
  overview: () => hrFetch('/overview'),
  catalog: () => hrFetch('/catalog'),
  portal: () => hrFetch('/portal'),
  rules: () => hrFetch('/rules'),
  planning: (query = '') => hrFetch(`/planning${query}`),
  contracts: () => hrFetch('/contracts'),
  leaves: () => hrFetch('/leaves'),
  timesheets: () => hrFetch('/timesheets'),
  replacements: () => hrFetch('/replacements'),
  dossier: (id) => hrFetch(`/agents/${id}`),
  createContract: (body) => hrFetch('/contracts', { method: 'POST', body }),
  amendContract: (id, body) => hrFetch(`/contracts/${id}/amendments`, { method: 'POST', body }),
  recordCard: (body) => hrFetch('/cards', { method: 'POST', body }),
  recordTraining: (body) => hrFetch('/trainings', { method: 'POST', body }),
  createVacation: (body) => hrFetch('/vacations', { method: 'POST', body }),
  assign: (id, body) => hrFetch(`/vacations/${id}/assign`, { method: 'POST', body }),
  createPeriod: (body) => hrFetch('/periods', { method: 'POST', body }),
  snapshot: (body) => hrFetch('/versions', { method: 'POST', body }),
  compare: (left, right) => hrFetch(`/versions/compare?left=${left}&right=${right}`),
  publish: (body) => hrFetch('/publish', { method: 'POST', body }),
  recurrence: (body) => hrFetch('/recurrence', { method: 'POST', body }),
  duplicateWeek: (body) => hrFetch('/duplicate-week', { method: 'POST', body }),
  propose: (body) => hrFetch('/auto/propose', { method: 'POST', body }),
  applyProposal: (body) => hrFetch('/auto/apply', { method: 'POST', body }),
  requestLeave: (body) => hrFetch('/leaves', { method: 'POST', body }),
  decideLeave: (id, body) => hrFetch(`/leaves/${id}/decide`, { method: 'POST', body }),
  recordAbsence: (body) => hrFetch('/absences', { method: 'POST', body }),
  requestReplacement: (body) => hrFetch('/replacements', { method: 'POST', body }),
  eligible: (id) => hrFetch(`/replacements/${id}/eligible`),
  proposeReplacement: (id, body) => hrFetch(`/replacements/${id}/propose`, { method: 'POST', body }),
  buildTimesheet: (body) => hrFetch('/timesheets', { method: 'POST', body }),
  validateTimesheet: (id) => hrFetch(`/timesheets/${id}/validate`, { method: 'POST', body: {} }),
  correctTimesheet: (id, body) => hrFetch(`/timesheets/${id}/correct`, { method: 'POST', body }),
  openPayroll: (body) => hrFetch('/payroll/periods', { method: 'POST', body }),
  computePayroll: (id, body) => hrFetch(`/payroll/periods/${id}/compute`, { method: 'POST', body }),
  closePayroll: (id) => hrFetch(`/payroll/periods/${id}/close`, { method: 'POST', body: {} }),
  exportPayroll: (id, body) => hrFetch(`/payroll/periods/${id}/export`, { method: 'POST', body }),
  estimateCost: (body) => hrFetch('/costs', { method: 'POST', body }),
};
