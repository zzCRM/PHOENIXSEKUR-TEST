function hoursBetween(start, end) {
  if (!start || !end) return 0;
  const [sh, sm] = String(start).split(':').map(Number);
  const [eh, em] = String(end).split(':').map(Number);
  if ([sh, sm, eh, em].some((value) => Number.isNaN(value))) return 0;
  const from = sh * 60 + sm;
  const to = eh * 60 + em;
  const minutes = to >= from ? to - from : 24 * 60 - from + to;
  return minutes / 60;
}

export function computeMarge({ sites = [], clients = [], agents = [], prises = [], invoices = [], start = '', end = '' } = {}) {
  const agentRate = Object.fromEntries(agents.map((agent) => [agent.id, Number(agent.hourly_rate) || 0]));
  const clientById = Object.fromEntries(clients.map((client) => [client.id, client]));
  const inPeriod = (date) => {
    if (!date) return false;
    if (start && date < start) return false;
    if (end && date > end) return false;
    return true;
  };

  const bySite = sites.map((site) => {
    const client = clientById[site.client_id] || {};
    const saleRate = Number(client.tarification?.taux_horaire_base) || 0;
    const rows = prises.filter((prise) => prise.site_id === site.id && inPeriod(prise.date) && prise.actual_start);
    let hours = 0;
    let cost = 0;
    for (const prise of rows) {
      const duration = hoursBetween(prise.actual_start, prise.actual_end || prise.planned_end);
      hours += duration;
      cost += duration * (agentRate[prise.agent_id] || 0);
    }
    const revenue = hours * saleRate;
    return {
      site_id: site.id,
      site_name: site.name || site.id,
      client_id: site.client_id || '',
      client_name: client.company_name || site.client_name || '',
      hours,
      revenue,
      cost,
      marge: revenue - cost,
    };
  });

  const known = new Map(clients.map((client) => [client.id, client]));
  for (const invoice of invoices) {
    if (invoice.client_id && !known.has(invoice.client_id)) {
      known.set(invoice.client_id, { id: invoice.client_id, company_name: invoice.client_name || invoice.client_id });
    }
  }
  for (const site of sites) {
    if (site.client_id && !known.has(site.client_id)) {
      known.set(site.client_id, { id: site.client_id, company_name: site.client_name || site.client_id });
    }
  }

  const byClient = [...known.values()].map((client) => {
    const billed = invoices
      .filter((invoice) => invoice.client_id === client.id && (invoice.doc_type || 'facture') === 'facture' && inPeriod(invoice.date))
      .reduce((sum, invoice) => sum + (Number(invoice.total_ht ?? invoice.total_ttc) || 0), 0);
    const siteRows = bySite.filter((row) => row.client_id === client.id);
    const cost = siteRows.reduce((sum, row) => sum + row.cost, 0);
    const hours = siteRows.reduce((sum, row) => sum + row.hours, 0);
    return {
      client_id: client.id,
      client_name: client.company_name || client.id,
      hours,
      billed,
      cost,
      marge: billed - cost,
    };
  });

  return { bySite, byClient };
}
