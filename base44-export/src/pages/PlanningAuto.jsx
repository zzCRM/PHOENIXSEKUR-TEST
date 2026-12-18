import React, { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import PageHeader from '@/components/shared/PageHeader';
import { useCompany } from '@/lib/useCompany';
import { suggestAssignments } from '../../../shared/planningAuto.js';
import { toast } from 'sonner';

export default function PlanningAuto() {
  const { companyId } = useCompany();
  const qc = useQueryClient();
  const { data: missions = [] } = useQuery({
    queryKey: ['missions', companyId],
    queryFn: () => base44.entities.Mission.filter({ company_id: companyId }, '-date', 5000),
    enabled: !!companyId,
  });
  const { data: agents = [] } = useQuery({
    queryKey: ['agents', companyId],
    queryFn: () => base44.entities.Agent.filter({ company_id: companyId }),
    enabled: !!companyId,
  });

  const suggestions = useMemo(() => suggestAssignments(missions.map((item) => ({ ...item })), agents), [missions, agents]);

  const applyMut = useMutation({
    mutationFn: (row) => base44.entities.Mission.update(row.mission_id, { agent_id: row.agent_id, agent_name: row.agent_name }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['missions'] }); toast.success('Collaborateur affecté'); },
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="space-y-4">
      <PageHeader title="Planning automatique" subtitle="Proposition d’affectation pour les services encore sans collaborateur. Rien n’est modifié tant que vous n’appliquez pas la ligne." />
      {suggestions.length === 0 && <p className="text-sm text-muted-foreground">Tous les services ont déjà un collaborateur.</p>}
      {suggestions.map((row) => (
        <Card key={row.mission_id} className="p-3 flex items-center justify-between gap-3">
          <div>
            <p className="font-medium">{row.date} · {row.site_name || 'Site'}</p>
            <p className="text-xs text-muted-foreground">{row.start_time}–{row.end_time} · {row.agent_name || row.reason}</p>
          </div>
          {row.agent_id && <Button size="sm" onClick={() => applyMut.mutate(row)}>Affecter</Button>}
        </Card>
      ))}
    </div>
  );
}
