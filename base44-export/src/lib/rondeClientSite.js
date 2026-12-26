export function clientLabel(client) {
  return client?.company_name || client?.name || client?.client_name || '';
}

export function sitesForClient(sites = [], clientId = '') {
  if (!clientId) return [];
  return sites.filter((site) => site.client_id === clientId);
}

export function applyClientChoice(form, client) {
  const keepSite = Boolean(form.site_id) && form.client_id === client?.id;
  return {
    ...form,
    client_id: client?.id || '',
    client_name: clientLabel(client),
    site_id: keepSite ? form.site_id : '',
    site_name: keepSite ? form.site_name : '',
  };
}

export function applySiteChoice(form, site, clients = []) {
  const client = clients.find((row) => row.id === site?.client_id);
  return {
    ...form,
    site_id: site?.id || '',
    site_name: site?.name || '',
    client_id: site?.client_id || form.client_id || '',
    client_name: clientLabel(client) || site?.client_name || form.client_name || '',
  };
}
