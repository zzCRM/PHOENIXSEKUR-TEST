import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Plug } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import PageHeader from '@/components/shared/PageHeader';
import { useCompany } from '@/lib/useCompany';
import { toast } from 'sonner';

const STATUS = {
  non_branche: 'Non branché',
  pret: 'Prêt',
  erreur: 'Erreur',
};

export default function Connexions() {
  const { isAdmin } = useCompany();
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState({});
  const [freshKey, setFreshKey] = useState('');
  const [keyName, setKeyName] = useState('Export paie');

  const { data, isLoading } = useQuery({
    queryKey: ['connect'],
    queryFn: () => base44.connect.list(),
    enabled: isAdmin,
  });
  const { data: keysData } = useQuery({
    queryKey: ['connect-keys'],
    queryFn: () => base44.connect.keys(),
    enabled: isAdmin,
  });

  const connectors = data?.connectors || [];
  const keys = keysData?.keys || [];

  const saveMut = useMutation({
    mutationFn: ({ kind, payload }) => base44.connect.save(kind, payload),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['connect'] }); toast.success('Connexion enregistrée'); },
    onError: (error) => toast.error(error.message),
  });
  const testMut = useMutation({
    mutationFn: (kind) => base44.connect.test(kind),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['connect'] }); toast.success('Connexion vérifiée'); },
    onError: (error) => { qc.invalidateQueries({ queryKey: ['connect'] }); toast.error(error.message); },
  });
  const createKeyMut = useMutation({
    mutationFn: () => base44.connect.createKey(keyName),
    onSuccess: (created) => {
      setFreshKey(created.token);
      qc.invalidateQueries({ queryKey: ['connect-keys'] });
      toast.success('Clé créée. Copiez-la maintenant, elle ne sera plus affichée.');
    },
    onError: (error) => toast.error(error.message),
  });
  const revokeMut = useMutation({
    mutationFn: (id) => base44.connect.revokeKey(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['connect-keys'] }); toast.success('Clé révoquée'); },
  });

  const origin = useMemo(() => `${window.location.origin}/api/v1`, []);

  if (!isAdmin) {
    return <p className="text-sm text-muted-foreground">Les connexions sont réservées à l’administrateur.</p>;
  }

  const draftFor = (item) => drafts[item.kind] || {
    provider: item.saved?.provider || item.providers[0].id,
    enabled: item.saved?.enabled || false,
    config: { ...(item.saved?.config || {}) },
    secret: {},
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Connexions" subtitle="API de la société et branchements SMS, paie, comptabilité, banque et CRM. Rien n’est appelé tant que les identifiants ne sont pas enregistrés." />

      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4" />
          <h2 className="font-semibold">Clés API</h2>
        </div>
        <p className="text-sm text-muted-foreground">Lecture seule, limitée à votre société. Adresse : <code>{origin}</code></p>
        <p className="text-xs text-muted-foreground">Points : /sites, /agents, /main-courante, /heures, /factures. En-tête : Authorization: Bearer psk_…</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <Input value={keyName} onChange={(event) => setKeyName(event.target.value)} placeholder="Nom de la clé" />
          <Button onClick={() => createKeyMut.mutate()} disabled={createKeyMut.isPending}>Créer une clé</Button>
        </div>
        {freshKey && (
          <div className="flex items-center gap-2 rounded-md border p-2">
            <code className="text-xs break-all flex-1">{freshKey}</code>
            <Button variant="outline" size="sm" onClick={() => { navigator.clipboard.writeText(freshKey); toast.success('Clé copiée'); }}>
              <Copy className="w-3.5 h-3.5" />
            </Button>
          </div>
        )}
        <div className="space-y-2">
          {keys.map((key) => (
            <div key={key.id} className="flex items-center justify-between gap-2 text-sm border rounded-md p-2">
              <div>
                <p className="font-medium">{key.name}</p>
                <p className="text-xs text-muted-foreground">{key.prefix}… {key.revoked_at ? 'révoquée' : 'active'}</p>
              </div>
              {!key.revoked_at && <Button variant="outline" size="sm" onClick={() => revokeMut.mutate(key.id)}>Révoquer</Button>}
            </div>
          ))}
        </div>
      </Card>

      {isLoading && <p className="text-sm text-muted-foreground">Chargement des connexions…</p>}
      {connectors.map((item) => {
        const draft = draftFor(item);
        const provider = item.providers.find((entry) => entry.id === draft.provider) || item.providers[0];
        return (
          <Card key={item.kind} className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold flex items-center gap-2"><Plug className="w-4 h-4" />{item.label}</h2>
                <p className="text-sm text-muted-foreground">{item.help}</p>
              </div>
              <span className="text-xs border rounded-full px-2 py-1">{STATUS[item.saved?.status] || 'Non branché'}</span>
            </div>
            {item.saved?.last_error && <p className="text-xs text-amber-700">{item.saved.last_error}</p>}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {provider.fields.map((field) => (
                <div key={field.key} className="space-y-1">
                  <Label>{field.label}</Label>
                  <Input
                    type={field.secret ? 'password' : 'text'}
                    value={field.secret ? (draft.secret[field.key] || '') : (draft.config[field.key] || '')}
                    placeholder={field.secret && item.saved?.secrets?.includes(field.key) ? 'Déjà enregistré' : ''}
                    onChange={(event) => {
                      const value = event.target.value;
                      setDrafts((current) => ({
                        ...current,
                        [item.kind]: {
                          ...draft,
                          config: field.secret ? draft.config : { ...draft.config, [field.key]: value },
                          secret: field.secret ? { ...draft.secret, [field.key]: value } : draft.secret,
                        },
                      }));
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={draft.enabled} onCheckedChange={(enabled) => setDrafts((current) => ({ ...current, [item.kind]: { ...draft, enabled } }))} />
                Activer
              </label>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => testMut.mutate(item.kind)} disabled={testMut.isPending}>Tester</Button>
                <Button onClick={() => saveMut.mutate({ kind: item.kind, payload: draft })} disabled={saveMut.isPending}>Enregistrer</Button>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
