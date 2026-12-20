import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Shield } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import PageHeader from '@/components/shared/PageHeader';
import { ptiApi } from '@/api/ptiClient';

export default function CentrePti() {
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const overview = useQuery({ queryKey: ['pti-overview'], queryFn: ptiApi.overview, refetchInterval: 8000 });
  const detail = useQuery({
    queryKey: ['pti-alert', selected],
    queryFn: () => ptiApi.detail(selected),
    enabled: Boolean(selected),
  });
  const data = overview.data || {};
  const distress = data.distress_alerts || [];
  const technical = data.technical_alerts_list || [];

  async function act(action, extra = {}) {
    setError('');
    try {
      await ptiApi.act(selected, { action, ...extra });
      await Promise.all([overview.refetch(), detail.refetch()]);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        MODE TEST PTI — simulation locale. Ce logiciel n’est pas un dispositif de protection validé. Aucune chaîne de secours réelle.
      </div>
      <PageHeader title="Centre PTI / DATI" description="Détresse distincte des anomalies de planning. Notification ≠ intervention." />
      <div className="grid gap-3 md:grid-cols-4">
        {[
          ['Protection active', data.agents_protection_active],
          ['Protection dégradée', data.agents_protection_degradee],
          ['Protection indisponible', data.agents_protection_indisponible],
          ['Détresses ouvertes', data.open_distress],
          ['Non acquittées', data.unacked_distress],
          ['Escaladées', data.escalated_distress],
          ['Interventions', data.interventions],
          ['Alertes techniques', data.technical_alerts],
        ].map(([label, value]) => (
          <Card key={label} className="p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold">{value ?? '—'}</p>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 border-red-300">
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-red-800"><AlertTriangle className="h-4 w-4" /> Alertes de détresse</h2>
          <div className="space-y-2">
            {distress.map((alert) => (
              <button key={alert.id} className="w-full rounded border border-red-200 bg-red-50 p-3 text-left" onClick={() => setSelected(alert.id)}>
                <div className="flex items-center justify-between">
                  <span className="font-medium">{alert.alertType} · {alert.agentId}</span>
                  <Badge variant="destructive">{alert.status}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">Reçue {alert.receivedAt} · localisation {alert.locationState}</p>
              </button>
            ))}
            {!distress.length && <p className="text-sm text-muted-foreground">Aucune détresse ouverte.</p>}
          </div>
        </Card>
        <Card className="p-4">
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><Shield className="h-4 w-4" /> Traitement humain</h2>
          {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
          {!selected && <p className="text-sm text-muted-foreground">Sélectionnez une alerte.</p>}
          {selected && (
            <div className="space-y-2">
              <p className="text-sm">Statut : {detail.data?.alert?.status}. Acquittement ≠ résolution.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => act('acknowledge')}>Acquitter</Button>
                <Button size="sm" variant="outline" onClick={() => act('takeover')}>Prendre en charge</Button>
                <Button size="sm" variant="outline" onClick={() => act('contact', { detail: 'Tentative de contact' })}>Contact</Button>
                <Button size="sm" variant="outline" onClick={() => act('intervene', { measures: 'Intervention interne simulée' })}>Intervenir</Button>
                <Button size="sm" variant="outline" onClick={() => act('escalate')}>Escalader</Button>
                <Button size="sm" variant="outline" onClick={() => act('secure', { measures: 'Mise en sécurité simulée' })}>Mise en sécurité</Button>
                <Button size="sm" variant="outline" onClick={() => act('close', { motif: 'Clôture de test documentée' })}>Clôturer</Button>
                <Button size="sm" variant="outline" onClick={async () => {
                  const blob = await ptiApi.report(selected);
                  const url = URL.createObjectURL(blob);
                  window.open(url, '_blank');
                }}>Rapport PDF</Button>
              </div>
            </div>
          )}
        </Card>
      </div>
      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Alertes techniques</h2>
        {technical.map((alert) => (
          <p key={alert.id} className="text-sm">{alert.alertType} · {alert.status} · cause {alert.details?.cause || 'inconnue'}</p>
        ))}
        {!technical.length && <p className="text-sm text-muted-foreground">Aucune alerte technique ouverte.</p>}
      </Card>
      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Appareils</h2>
        {(data.devices || []).map((device) => (
          <p key={device.device_id} className="text-sm">
            {device.agent_id} · batterie {device.battery_level ?? 'inconnue'} · {device.communication_state} · localisation {device.location_state} · cause {device.cause}
          </p>
        ))}
      </Card>
    </div>
  );
}
