import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapContainer, TileLayer, CircleMarker, Circle, Popup, Polyline, useMap } from 'react-leaflet';
import { AlertTriangle, Radio, Route, Shield } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import PageHeader from '@/components/shared/PageHeader';
import { supervisionApi } from '@/api/supervisionClient';
import { checkpointTone, roundProgress, tracedPath } from '@/lib/roundTrace';
import 'leaflet/dist/leaflet.css';

const STAT_LABELS = [
  ['expected_agents', 'Agents attendus'],
  ['agents_in_service', 'En service'],
  ['agents_paused', 'En pause'],
  ['agents_absent', 'Absents'],
  ['agents_late', 'En retard'],
  ['active_sites', 'Sites actifs'],
  ['covered_posts', 'Postes couverts'],
  ['uncovered_posts', 'Postes non couverts'],
  ['rounds_planned', 'Rondes prévues'],
  ['rounds_in_progress', 'Rondes en cours'],
  ['rounds_incomplete', 'Rondes incomplètes'],
  ['open_alerts', 'Alertes ouvertes'],
  ['critical_alerts', 'Alertes critiques'],
  ['unacked_alerts', 'Non acquittées'],
  ['open_incidents', 'Incidents en cours'],
];

const REPORTS = [
  ['quotidien', 'Quotidien'],
  ['couverture', 'Couverture'],
  ['anomalies', 'Anomalies'],
  ['rondes', 'Rondes'],
  ['retards_absences', 'Retards et absences'],
  ['incidents', 'Incidents'],
  ['alertes_non_traitees', 'Alertes non traitées'],
];

function FitRoundMap({ points }) {
  const map = useMap();
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) {
      map.setView(points[0], 16);
      return;
    }
    map.fitBounds(points, { padding: [24, 24] });
  }, [map, points]);
  return null;
}

const EMPTY_FILTERS = {
  company_id: '',
  agency_id: '',
  client_id: '',
  site_id: '',
  post_id: '',
  agent_id: '',
  alert_type: '',
  severity: '',
  status: '',
  from: '',
  to: '',
};

export default function CentreSupervision() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [selected, setSelected] = useState(null);
  const [comment, setComment] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [actionError, setActionError] = useState('');
  const [roundSiteId, setRoundSiteId] = useState('');
  const [selectedRoundId, setSelectedRoundId] = useState(null);
  const query = useMemo(() => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
    const text = params.toString();
    return text ? `?${text}` : '';
  }, [filters]);

  const overview = useQuery({ queryKey: ['supervision-overview', query], queryFn: () => supervisionApi.overview(query), refetchInterval: 15000 });
  const alerts = useQuery({ queryKey: ['supervision-alerts', query], queryFn: () => supervisionApi.alerts(query), refetchInterval: 15000 });
  const map = useQuery({ queryKey: ['supervision-map', filters.site_id], queryFn: () => supervisionApi.map(filters.site_id ? `?site_id=${filters.site_id}` : ''), refetchInterval: 20000 });
  const rounds = useQuery({
    queryKey: ['supervision-rounds', roundSiteId],
    queryFn: () => supervisionApi.rounds(roundSiteId ? `?site_id=${roundSiteId}` : ''),
    refetchInterval: 8000,
  });
  const detail = useQuery({ queryKey: ['supervision-alert', selected], queryFn: () => supervisionApi.alert(selected), enabled: Boolean(selected) });
  const liveRounds = rounds.data?.live || [];
  const historyRounds = rounds.data?.history || [];
  const liveKey = liveRounds.map((row) => row.id).join(',');
  const historyKey = historyRounds.map((row) => row.id).join(',');
  useEffect(() => {
    if (liveRounds[0]) {
      setSelectedRoundId((prev) => (liveRounds.some((row) => row.id === prev) ? prev : liveRounds[0].id));
      return;
    }
    setSelectedRoundId((prev) => (historyRounds.some((row) => row.id === prev) ? prev : (historyRounds[0]?.id || null)));
  }, [liveKey, historyKey]);
  const selectedRound = [...liveRounds, ...historyRounds].find((row) => row.id === selectedRoundId) || liveRounds[0] || historyRounds[0] || null;
  const selectedPath = tracedPath(selectedRound || {});
  const mapPoints = useMemo(() => {
    const fromCheckpoints = (selectedRound?.checkpoints || [])
      .filter((checkpoint) => Number.isFinite(Number(checkpoint.latitude)) && Number.isFinite(Number(checkpoint.longitude)))
      .map((checkpoint) => [Number(checkpoint.latitude), Number(checkpoint.longitude)]);
    if (fromCheckpoints.length) return fromCheckpoints;
    return selectedPath.map((point) => [point.latitude, point.longitude]);
  }, [selectedRound, selectedPath]);

  const stats = overview.data || {};
  const worker = stats.worker || {};

  function setFilter(key, value) {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  async function act(fn) {
    setActionError('');
    try {
      await fn();
      await Promise.all([overview.refetch(), alerts.refetch(), selected ? detail.refetch() : Promise.resolve()]);
    } catch (err) {
      setActionError(err.message || 'Action refusée');
    }
  }

  async function download(kind, format) {
    setActionError('');
    try {
      const blob = await supervisionApi.report(kind, format);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${kind}.${format === 'pdf' ? 'pdf' : 'xlsx'}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(err.message || 'Export refusé');
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Centre de supervision" subtitle="Surveillance autonome. Le serveur reste l’autorité." />
      <div className="grid gap-3 md:grid-cols-4">
        {STAT_LABELS.map(([key, label]) => (
          <Card key={key} className="p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold">{stats[key] ?? '—'}</p>
          </Card>
        ))}
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">État du worker</p>
          <p className="text-lg font-semibold">{worker.available ? 'disponible' : 'indisponible'}</p>
        </Card>
      </div>

      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold flex items-center gap-2"><Route className="w-4 h-4" /> Rondes en direct</h2>
          <select
            className="border rounded-md px-3 py-2 text-sm bg-background"
            aria-label="Site de la ronde"
            value={roundSiteId}
            onChange={(e) => { setRoundSiteId(e.target.value); setSelectedRoundId(null); }}
          >
            <option value="">Tous les sites</option>
            {(rounds.data?.sites || []).map((site) => (
              <option key={site.id} value={site.id}>{site.name}</option>
            ))}
          </select>
        </div>
        <p className="text-xs text-muted-foreground">Quand un agent part en ronde, les points de contrôle se tracent au fur et à mesure. L’historique ci-dessous porte sur la journée, heure de Paris.</p>
        {rounds.error && <p className="text-sm text-destructive">{rounds.error.message}</p>}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            {liveRounds.length === 0 && <p className="text-sm text-muted-foreground">Aucune ronde en cours{roundSiteId ? ' sur ce site' : ''}.</p>}
            {liveRounds.map((run) => {
              const progress = roundProgress(run);
              return (
                <button key={run.id} className={`w-full text-left border rounded-lg p-3 ${selectedRound?.id === run.id ? 'border-primary' : ''}`} onClick={() => setSelectedRoundId(run.id)}>
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{run.agent_name || 'Agent'} · {run.site_name || 'Site'}</span>
                    <Badge>{run.status}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{run.template_name || 'Ronde'} · {progress.label} points · début {run.started_at ? new Date(run.started_at).toLocaleTimeString('fr-FR') : '—'}</p>
                </button>
              );
            })}
            {selectedRound && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Points de contrôle tracés</p>
                {(selectedRound.checkpoints || []).length === 0 && <p className="text-sm text-muted-foreground">Ronde libre : les scans apparaîtront ici dès qu’un point est validé.</p>}
                <ol className="space-y-2">
                  {(selectedRound.checkpoints || []).map((checkpoint) => {
                    const tone = checkpointTone(checkpoint.status);
                    return (
                      <li key={checkpoint.id} className="flex items-start gap-2 text-sm">
                        <span className={`mt-1 h-2.5 w-2.5 rounded-full ${tone === 'done' ? 'bg-emerald-600' : tone === 'skipped' ? 'bg-amber-500' : 'bg-slate-300'}`} />
                        <span>
                          {checkpoint.sequence}. {checkpoint.name} · {checkpoint.status === 'valide' ? 'tracé' : checkpoint.status === 'saute' ? 'sauté' : 'en attente'}
                          {checkpoint.scanned_at ? ` · ${new Date(checkpoint.scanned_at).toLocaleTimeString('fr-FR')}` : ''}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </div>
          <div className="h-72 rounded-lg overflow-hidden">
            <MapContainer center={[46.6, 2.4]} zoom={5} className="h-full w-full">
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <FitRoundMap points={mapPoints} />
              {(selectedRound?.checkpoints || []).filter((checkpoint) => Number.isFinite(Number(checkpoint.latitude)) && Number.isFinite(Number(checkpoint.longitude))).map((checkpoint) => (
                <CircleMarker
                  key={checkpoint.id}
                  center={[checkpoint.latitude, checkpoint.longitude]}
                  radius={8}
                  pathOptions={{ color: checkpoint.status === 'valide' ? '#15803d' : checkpoint.status === 'saute' ? '#b45309' : '#64748b' }}
                >
                  <Popup>{checkpoint.sequence}. {checkpoint.name} · {checkpoint.status}</Popup>
                </CircleMarker>
              ))}
              {selectedPath.length >= 2 && (
                <Polyline positions={selectedPath.map((point) => [point.latitude, point.longitude])} pathOptions={{ color: '#0f766e' }} />
              )}
            </MapContainer>
          </div>
        </div>
        <div className="space-y-2">
          <h3 className="font-medium">Historique des rondes de la journée</h3>
          {historyRounds.length === 0 && <p className="text-sm text-muted-foreground">Aucune ronde enregistrée aujourd’hui{roundSiteId ? ' sur ce site' : ''}.</p>}
          {historyRounds.map((run) => {
            const progress = roundProgress(run);
            return (
              <button key={`hist-${run.id}`} className="w-full text-left border rounded-lg p-3" onClick={() => setSelectedRoundId(run.id)}>
                <div className="flex justify-between gap-2">
                  <span>{run.agent_name || 'Agent'} · {run.site_name || 'Site'} · {run.template_name || 'Ronde'}</span>
                  <Badge variant="outline">{run.status}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {progress.label} points · {run.started_at ? new Date(run.started_at).toLocaleTimeString('fr-FR') : '—'}
                  {run.ended_at ? ` → ${new Date(run.ended_at).toLocaleTimeString('fr-FR')}` : ' · en cours'}
                </p>
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="p-4 grid gap-3 md:grid-cols-4">
        <Input placeholder="Société" value={filters.company_id} onChange={(e) => setFilter('company_id', e.target.value)} />
        <Input placeholder="Agence" value={filters.agency_id} onChange={(e) => setFilter('agency_id', e.target.value)} />
        <Input placeholder="Client" value={filters.client_id} onChange={(e) => setFilter('client_id', e.target.value)} />
        <Input placeholder="Site" value={filters.site_id} onChange={(e) => setFilter('site_id', e.target.value)} />
        <Input placeholder="Poste" value={filters.post_id} onChange={(e) => setFilter('post_id', e.target.value)} />
        <Input placeholder="Agent" value={filters.agent_id} onChange={(e) => setFilter('agent_id', e.target.value)} />
        <Input placeholder="Type d’anomalie" value={filters.alert_type} onChange={(e) => setFilter('alert_type', e.target.value)} />
        <Input placeholder="Gravité" value={filters.severity} onChange={(e) => setFilter('severity', e.target.value)} />
        <Input placeholder="Statut" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} />
        <Input type="datetime-local" aria-label="Début de période" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} />
        <Input type="datetime-local" aria-label="Fin de période" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-3">
          <h2 className="font-semibold flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Alertes</h2>
          {(alerts.data || []).map((alert) => (
            <button key={alert.id} className="w-full text-left border rounded-lg p-3" onClick={() => setSelected(alert.id)}>
              <div className="flex justify-between gap-2">
                <span>{alert.title}</span>
                <Badge>{alert.severity}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">{alert.alert_type} · {alert.status}{alert.acknowledged_not_resolved ? ' · acquittée, non résolue' : ''}</p>
            </button>
          ))}
        </Card>
        <Card className="p-4 space-y-3">
          <h2 className="font-semibold flex items-center gap-2"><Shield className="w-4 h-4" /> Traitement</h2>
          {!detail.data && <p className="text-sm text-muted-foreground">Sélectionnez une alerte.</p>}
          {actionError && <p className="text-sm text-destructive">{actionError}</p>}
          {detail.data && (
            <>
              <p className="font-medium">{detail.data.title}</p>
              <p className="text-sm">Statut : {detail.data.status}. Un acquittement n’est pas une résolution.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => act(() => supervisionApi.ack(detail.data.id, { comment }))}>Acquitter</Button>
                <Button size="sm" variant="outline" onClick={() => act(() => supervisionApi.progress(detail.data.id, {}))}>Prendre en charge</Button>
                <Button size="sm" variant="outline" onClick={() => act(() => supervisionApi.escalate(detail.data.id, { reason: 'Escalade manuelle' }))}>Escalader</Button>
                <Button size="sm" variant="outline" onClick={() => act(() => supervisionApi.resolve(detail.data.id, { reason: comment || 'Condition métier résolue' }))}>Résoudre</Button>
                <Button size="sm" variant="outline" onClick={() => act(() => supervisionApi.close(detail.data.id, { reason: comment || 'Clôture motivée' }))}>Clôturer</Button>
                <Button size="sm" variant="outline" onClick={() => act(() => supervisionApi.cancel(detail.data.id, { reason: comment }))}>Annuler</Button>
              </div>
              <Input placeholder="Identifiant du responsable" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} />
              <Button size="sm" variant="secondary" onClick={() => act(() => supervisionApi.assign(detail.data.id, { assignee_id: assigneeId }))}>Affecter</Button>
              <Input placeholder="Commentaire ou mesure" value={comment} onChange={(e) => setComment(e.target.value)} />
              <Button size="sm" variant="secondary" onClick={() => act(() => supervisionApi.comment(detail.data.id, { comment, measures: comment }))}>Ajouter</Button>
              <div className="text-xs space-y-1">
                {(detail.data.events || []).map((event) => (
                  <p key={event.id}>{event.kind} · {event.from_status || '—'} → {event.to_status || '—'} · {event.comment || ''}</p>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>

      <Card className="p-4 space-y-3">
        <h2 className="font-semibold">Rapports</h2>
        <p className="text-xs text-muted-foreground">Exports réservés aux responsables. Destinataires de planification : essais uniquement.</p>
        <div className="flex flex-wrap gap-2">
          {REPORTS.map(([kind, label]) => (
            <div key={kind} className="flex gap-1">
              <Button size="sm" variant="outline" onClick={() => download(kind, 'xlsx')}>{label} XLSX</Button>
              <Button size="sm" variant="ghost" onClick={() => download(kind, 'pdf')}>PDF</Button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><Radio className="w-4 h-4" /> Carte opérationnelle</h2>
        <p className="text-xs text-muted-foreground">Une position obsolète n’est jamais présentée comme actuelle. Les positions hors service ne sont pas affichées.</p>
        <div className="h-80 rounded-lg overflow-hidden">
          <MapContainer center={[46.6, 2.4]} zoom={5} className="h-full w-full">
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            {(map.data?.sites || []).filter((site) => site.latitude && site.longitude).map((site) => (
              <CircleMarker key={site.id} center={[site.latitude, site.longitude]} radius={8} pathOptions={{ color: '#0f766e' }}>
                <Popup>{site.name}</Popup>
              </CircleMarker>
            ))}
            {(map.data?.sites || []).filter((site) => site.geofence?.centerLat).map((site) => (
              <Circle key={`g-${site.id}`} center={[site.geofence.centerLat, site.geofence.centerLng]} radius={site.geofence.radiusM || 200} pathOptions={{ color: '#0369a1' }} />
            ))}
            {(map.data?.agents || []).map((agent) => {
              const lat = agent.current ? agent.latitude : agent.last_known_latitude;
              const lng = agent.current ? agent.longitude : agent.last_known_longitude;
              if (!lat || !lng) return null;
              return (
                <CircleMarker
                  key={agent.session_id}
                  center={[lat, lng]}
                  radius={7}
                  pathOptions={{ color: agent.stale || !agent.current ? '#b45309' : '#15803d' }}
                >
                  <Popup>
                    {agent.presence} · {agent.current ? 'position récente' : 'dernière position connue, non actuelle'}
                    <br />
                    {agent.captured_at || 'heure inconnue'} · précision {agent.accuracy_m ?? 'n.c.'}
                  </Popup>
                </CircleMarker>
              );
            })}
          </MapContainer>
        </div>
        <div className="space-y-2 text-sm">
          {(map.data?.agents || []).length === 0 && <p className="text-muted-foreground">Aucune position en service autorisée.</p>}
          {(map.data?.agents || []).map((agent) => (
            <p key={`list-${agent.session_id}`}>
              {agent.agent_ref || 'agent'} · {agent.presence} · {agent.current ? 'récente' : 'obsolète ou non actuelle'} · {agent.captured_at || 'heure inconnue'} · précision {agent.accuracy_m ?? 'n.c.'}
            </p>
          ))}
        </div>
      </Card>
    </div>
  );
}
