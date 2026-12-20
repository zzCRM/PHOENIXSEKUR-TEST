import React, { useMemo, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Download, Search } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { useCompany } from '@/lib/useCompany';
import EventTypeFilter from '@/components/main-courante/EventTypeFilter';
import MainCouranteTable from '@/components/main-courante/MainCouranteTable';
import MainCouranteFormDialog from '@/components/main-courante/MainCouranteFormDialog';
import { logbookApi } from '@/api/logbookClient';

function toEntry(event, sites, agents) {
  const occurred = event.occurred_at || event.server_at;
  const date = occurred ? String(occurred).slice(0, 10) : '';
  const time = occurred ? String(occurred).slice(11, 16) : '';
  const site = sites.find((item) => item.id === event.site_id);
  const agent = agents.find((item) => item.id === event.agent_id);
  return {
    ...event,
    date,
    time,
    content: event.description,
    event_type: event.category,
    event_label: event.category,
    code: event.category,
    site_name: site?.name,
    agent_name: agent ? `${agent.last_name || ''} ${agent.first_name || ''}`.trim() : event.agent_id,
    auto: event.origin === 'automatique',
  };
}

export default function MainCourantePage() {
  const { companyId } = useCompany();
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [view, setView] = useState('table');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [selectedSites, setSelectedSites] = useState(new Set());
  const [search, setSearch] = useState('');
  const [selectedCodes, setSelectedCodes] = useState(new Set());
  const [originFilter, setOriginFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [agentFilter, setAgentFilter] = useState('all');
  const [postFilter, setPostFilter] = useState('all');

  const { data: events = [] } = useQuery({
    queryKey: ['logbook_events', companyId],
    queryFn: () => logbookApi.events(),
    enabled: !!companyId,
  });
  const { data: incidents = [] } = useQuery({
    queryKey: ['logbook_incidents', companyId],
    queryFn: () => logbookApi.incidents(),
    enabled: !!companyId,
  });
  const { data: sites = [] } = useQuery({ queryKey: ['sites', companyId], queryFn: () => base44.entities.Site.filter({ company_id: companyId }), enabled: !!companyId });
  const { data: agents = [] } = useQuery({ queryKey: ['agents', companyId], queryFn: () => base44.entities.Agent.filter({ company_id: companyId }), enabled: !!companyId });

  const agentsMap = useMemo(() => Object.fromEntries(agents.map((a) => [a.id, a])), [agents]);
  const entries = useMemo(() => events.map((event) => toEntry(event, sites, agents)), [events, sites, agents]);

  const correctMut = useMutation({
    mutationFn: ({ id, motif }) => logbookApi.correct(id, { reason: motif, description: `Correction de ${id}` }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['logbook_events'] }),
    onError: (err) => toast.error(err?.message || 'Correction impossible'),
  });

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return entries
      .filter((e) => selectedSites.size === 0 || selectedSites.has(e.site_id))
      .filter((e) => (!dateRange.start || (e.date || '') >= dateRange.start) && (!dateRange.end || (e.date || '') <= dateRange.end))
      .filter((e) => selectedCodes.size === 0 || selectedCodes.has(e.code) || selectedCodes.has(e.category))
      .filter((e) => originFilter === 'all' || e.origin === originFilter)
      .filter((e) => severityFilter === 'all' || e.severity === severityFilter)
      .filter((e) => agentFilter === 'all' || e.agent_id === agentFilter)
      .filter((e) => postFilter === 'all' || e.post_id === postFilter)
      .filter((e) => !q ||
        (e.agent_name || '').toLowerCase().includes(q) ||
        (e.site_name || '').toLowerCase().includes(q) ||
        (e.content || '').toLowerCase().includes(q) ||
        (e.category || '').toLowerCase().includes(q)
      )
      .sort((a, b) => `${b.date || ''} ${b.time || ''}`.localeCompare(`${a.date || ''} ${a.time || ''}`));
  }, [entries, selectedSites, dateRange, selectedCodes, search, originFilter, severityFilter, agentFilter, postFilter]);

  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Main courante</h1>
          <p className="text-muted-foreground mt-1">Journal électronique append-only — événements manuels et automatiques</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" onClick={() => setView(view === 'table' ? 'chrono' : 'table')}>{view === 'table' ? 'Vue chronologique' : 'Vue tableau'}</Button>
          <Button variant="outline" onClick={async () => downloadBlob(await logbookApi.exportPdf(), 'main-courante.pdf')} className="gap-2"><Download className="w-4 h-4" /> PDF</Button>
          <Button variant="outline" onClick={async () => downloadBlob(await logbookApi.exportXlsx(), 'main-courante.xlsx')} className="gap-2"><Download className="w-4 h-4" /> Excel</Button>
          <Button onClick={() => setShowForm(true)} className="gap-2"><Plus className="w-4 h-4" /> Ajouter</Button>
        </div>
      </div>

      <Card className="p-3">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
          <EventTypeFilter
            selected={selectedCodes} onChange={setSelectedCodes}
            dateRange={dateRange} onDateRangeChange={setDateRange}
            selectedSites={selectedSites} onSelectedSitesChange={setSelectedSites}
            sites={sites}
          />
          <select className="border rounded-md h-9 px-2 text-sm" value={originFilter} onChange={(e) => setOriginFilter(e.target.value)}>
            <option value="all">Toutes origines</option>
            <option value="manuel">Manuel</option>
            <option value="automatique">Automatique</option>
          </select>
          <select className="border rounded-md h-9 px-2 text-sm" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
            <option value="all">Toutes gravités</option>
            <option value="info">Info</option>
            <option value="normal">Normal</option>
            <option value="attention">Attention</option>
            <option value="urgent">Urgent</option>
            <option value="majeur">Majeur</option>
          </select>
          <select className="border rounded-md h-9 px-2 text-sm" value={agentFilter} onChange={(e) => setAgentFilter(e.target.value)}>
            <option value="all">Tous agents</option>
            {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.last_name} {agent.first_name}</option>)}
          </select>
          <Input value={postFilter === 'all' ? '' : postFilter} onChange={(e) => setPostFilter(e.target.value.trim() || 'all')} placeholder="Poste" className="w-32" />
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher collaborateur, site, contenu..." className="pl-9" />
          </div>
        </div>
      </Card>

      {view === 'table' ? (
        <MainCouranteTable
          entries={filtered}
          agentsMap={agentsMap}
          onCorrect={(id) => {
            const motif = window.prompt('Motif de la correction');
            if (!motif || !motif.trim()) return;
            correctMut.mutate({ id, motif: motif.trim() });
          }}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((entry) => (
            <Card key={entry.id} className="p-4">
              <div className="flex items-center gap-2 mb-1">
                <Badge variant="outline">{entry.origin === 'automatique' ? 'Automatique' : 'Manuel'}</Badge>
                <Badge variant="outline">{entry.severity}</Badge>
                <span className="text-xs text-muted-foreground">{entry.date} {entry.time}</span>
              </div>
              <p className="font-medium">{entry.category}</p>
              <p className="text-sm text-muted-foreground">{entry.content}</p>
              {(entry.corrections || []).map((correction) => (
                <p key={correction.id} className="text-xs mt-2 text-amber-700">Correction : {correction.reason}</p>
              ))}
            </Card>
          ))}
        </div>
      )}

      <Card className="p-4">
        <h2 className="font-semibold mb-3">Incidents</h2>
        {incidents.length === 0 && <p className="text-sm text-muted-foreground">Aucun dossier incident.</p>}
        <div className="space-y-2">
          {incidents.map((incident) => (
            <div key={incident.id} className="flex items-center justify-between border rounded-lg p-3">
              <div>
                <p className="font-medium">{incident.reference}</p>
                <p className="text-sm text-muted-foreground">{incident.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{incident.status}</Badge>
                {incident.status !== 'cloture' && (
                  <Button variant="outline" size="sm" onClick={() => {
                    const next = { ouvert: 'pris_en_charge', pris_en_charge: 'en_cours', en_cours: 'resolu', resolu: 'cloture' }[incident.status];
                    if (!next) return;
                    logbookApi.incidentStatus(incident.id, { status: next, comment: next }).then(() => qc.invalidateQueries({ queryKey: ['logbook_incidents'] })).catch((err) => toast.error(err.message));
                  }}>Avancer</Button>
                )}
              </div>
            </div>
          ))}
        </div>
        {events[0] && (
          <Button className="mt-3" variant="outline" onClick={() => {
            logbookApi.openIncident({ event_id: events[0].id, severity: events[0].severity }).then(() => qc.invalidateQueries({ queryKey: ['logbook_incidents'] })).catch((err) => toast.error(err.message));
          }}>Ouvrir un incident depuis le dernier événement</Button>
        )}
      </Card>

      <MainCouranteFormDialog open={showForm} onOpenChange={setShowForm} sites={sites} agents={agents} />
    </div>
  );
}
