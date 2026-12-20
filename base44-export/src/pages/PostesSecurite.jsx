import React, { useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import PageHeader from '@/components/shared/PageHeader';
import { useCompany } from '@/lib/useCompany';
import { clockingApi } from '@/api/clockingClient';
import { toast } from 'sonner';

export default function PostesSecurite() {
  const { companyId } = useCompany();
  const [selected, setSelected] = useState(null);
  const [policy, setPolicy] = useState({ requireInstructionAck: false, gpsRequired: false, nfcRequired: false });
  const { data: posts = [] } = useQuery({
    queryKey: ['security_posts', companyId],
    queryFn: () => clockingApi.posts(),
    enabled: !!companyId,
  });
  const { data: sites = [] } = useQuery({
    queryKey: ['sites', companyId],
    queryFn: () => base44.entities.Site.filter({ company_id: companyId }),
    enabled: !!companyId,
  });
  const siteName = (id) => sites.find((site) => site.id === id)?.name || id;

  const save = async () => {
    if (!selected) return;
    try {
      await clockingApi.savePostPolicy(selected.id, policy);
      toast.success('Politique du poste enregistrée');
    } catch (error) {
      toast.error(error.message || 'Enregistrement impossible');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Postes de sécurité" subtitle="Politiques de prise de service, consignes et preuves par poste" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-2">
          {posts.length === 0 && <p className="text-sm text-muted-foreground">Aucun poste enregistré.</p>}
          {posts.map((post) => (
            <button
              key={post.id}
              type="button"
              className={`w-full text-left p-3 rounded-lg border ${selected?.id === post.id ? 'border-primary bg-primary/5' : 'border-border'}`}
              onClick={() => setSelected(post)}
            >
              <p className="font-medium">{post.name || post.id}</p>
              <p className="text-xs text-muted-foreground">{siteName(post.site_id)}</p>
            </button>
          ))}
        </Card>
        <Card className="p-4 space-y-4">
          {!selected && <p className="text-sm text-muted-foreground">Sélectionnez un poste pour régler sa politique.</p>}
          {selected && (
            <>
              <div>
                <Label>Consigne obligatoire avant prise de service</Label>
                <div className="mt-2"><Switch checked={policy.requireInstructionAck} onCheckedChange={(value) => setPolicy((prev) => ({ ...prev, requireInstructionAck: value }))} /></div>
              </div>
              <div>
                <Label>GPS obligatoire</Label>
                <div className="mt-2"><Switch checked={policy.gpsRequired} onCheckedChange={(value) => setPolicy((prev) => ({ ...prev, gpsRequired: value }))} /></div>
              </div>
              <div>
                <Label>NFC obligatoire</Label>
                <div className="mt-2"><Switch checked={policy.nfcRequired} onCheckedChange={(value) => setPolicy((prev) => ({ ...prev, nfcRequired: value }))} /></div>
              </div>
              <Input value={selected.name || ''} readOnly />
              <Button onClick={save}>Enregistrer la politique</Button>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
