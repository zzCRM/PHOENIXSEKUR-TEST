import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import PageHeader from '@/components/shared/PageHeader';
import { hrApi } from '@/api/hrClient';
import { base44 } from '@/api/base44Client';
import { useCompany } from '@/lib/useCompany';
import { filterPlanning, vacantPosts } from '@/lib/hrUi';

const TABS = [
  ['planning', 'Planning'],
  ['agents', 'Agents'],
  ['contrats', 'Contrats'],
  ['qualifications', 'Qualifications'],
  ['echeances', 'Échéances'],
  ['conges', 'Congés et absences'],
  ['remplacements', 'Remplacements'],
  ['temps', 'Temps de travail'],
  ['feuilles', 'Feuilles d’heures'],
  ['prepaie', 'Prépaie'],
  ['couts', 'Coûts du personnel'],
];

export default function PlanningRh() {
  const { companyId } = useCompany();
  const [tab, setTab] = useState('planning');
  const [view, setView] = useState('semaine');
  const [query, setQuery] = useState('');
  const [siteId, setSiteId] = useState('');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState([]);
  const [dragVacation, setDragVacation] = useState(null);
  const [assignAgentId, setAssignAgentId] = useState('');
  const [proposal, setProposal] = useState(null);
  const [agentId, setAgentId] = useState('');
  const [postId, setPostId] = useState('');
  const [startsAt, setStartsAt] = useState('2027-01-15T08:00');
  const [endsAt, setEndsAt] = useState('2027-01-15T16:00');
  const [contractKind, setContractKind] = useState('cdi');
  const [rate, setRate] = useState('1200');

  const overview = useQuery({ queryKey: ['hr-overview'], queryFn: hrApi.overview });
  const catalog = useQuery({ queryKey: ['hr-catalog'], queryFn: hrApi.catalog });
  const planning = useQuery({ queryKey: ['hr-planning'], queryFn: () => hrApi.planning() });
  const contracts = useQuery({ queryKey: ['hr-contracts'], queryFn: hrApi.contracts });
  const leaves = useQuery({ queryKey: ['hr-leaves'], queryFn: hrApi.leaves });
  const timesheets = useQuery({ queryKey: ['hr-timesheets'], queryFn: hrApi.timesheets });
  const replacements = useQuery({ queryKey: ['hr-replacements'], queryFn: hrApi.replacements });
  const rules = useQuery({ queryKey: ['hr-rules'], queryFn: hrApi.rules });
  const agents = useQuery({
    queryKey: ['agents', companyId],
    queryFn: () => base44.entities.Agent.filter({ company_id: companyId }),
    enabled: Boolean(companyId),
  });
  const sites = useQuery({
    queryKey: ['sites', companyId],
    queryFn: () => base44.entities.Site.filter({ company_id: companyId }),
    enabled: Boolean(companyId),
  });
  const posts = useQuery({
    queryKey: ['posts', companyId],
    queryFn: () => base44.entities.SecurityPost?.filter?.({ company_id: companyId }) || Promise.resolve([]),
    enabled: Boolean(companyId),
  });

  const vacations = planning.data?.vacations || [];
  const visible = useMemo(
    () => filterPlanning(vacations, { siteId, agentId, query }),
    [vacations, siteId, agentId, query],
  );
  const vacants = vacantPosts(visible);

  async function run(action) {
    setError('');
    try {
      await action();
      await Promise.all([
        overview.refetch(), planning.refetch(), contracts.refetch(), leaves.refetch(),
        timesheets.refetch(), replacements.refetch(),
      ]);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-800">
        Planning et RH locaux. Le serveur reste l’autorité métier. Aucun envoi réel, aucune DSN, aucun bulletin présenté comme juridiquement validé. PTI non opérationnel.
      </div>
      <PageHeader title="Planning et RH" subtitle="Vacations, contrats, qualifications, temps de travail et préparation de paie. Les règles non vérifiées restent à valider." />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="p-3 text-sm">Contrats {overview.data?.contracts ?? '—'}</Card>
        <Card className="p-3 text-sm">Congés en attente {overview.data?.leaves_pending ?? '—'}</Card>
        <Card className="p-3 text-sm">Remplacements ouverts {overview.data?.replacements_open ?? '—'}</Card>
        <Card className="p-3 text-sm">Feuilles ouvertes {overview.data?.timesheets_open ?? '—'}</Card>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap h-auto gap-1">
          {TABS.map(([id, label]) => <TabsTrigger key={id} value={id}>{label}</TabsTrigger>)}
        </TabsList>

        <TabsContent value="planning" className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {['jour', 'semaine', 'mois', 'agent', 'client', 'site', 'poste', 'agence', 'vacants'].map((item) => (
              <Button key={item} variant={view === item ? 'default' : 'outline'} size="sm" onClick={() => setView(item)}>{item}</Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Input placeholder="Recherche" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-xs" />
            <select className="border rounded-md px-3 py-2 text-sm" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              <option value="">Tous les sites</option>
              {(catalog.data?.sites || sites.data || []).map((site) => <option key={site.id} value={site.id}>{site.name || site.id}</option>)}
            </select>
            <select className="border rounded-md px-3 py-2 text-sm" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              <option value="">Tous les agents</option>
              {(catalog.data?.agents || agents.data || []).map((agent) => <option key={agent.id} value={agent.id}>{agent.name || agent.first_name || agent.email || agent.id}</option>)}
            </select>
          </div>
          <Card className="p-3 space-y-2">
            <p className="text-sm font-medium">Création rapide</p>
            <div className="flex flex-wrap gap-2">
              <select className="border rounded-md px-3 py-2 text-sm" value={postId} onChange={(e) => setPostId(e.target.value)}>
                <option value="">Poste</option>
                {(catalog.data?.posts || []).map((post) => <option key={post.id} value={post.id}>{post.name || post.id}</option>)}
              </select>
              <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
              <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
              <Button onClick={() => run(() => hrApi.createVacation({
                site_id: siteId || catalog.data?.sites?.[0]?.id || sites.data?.[0]?.id,
                post_id: postId || catalog.data?.posts?.[0]?.id,
                starts_at: new Date(startsAt).toISOString(),
                ends_at: new Date(endsAt).toISOString(),
              }))}>Créer</Button>
              <Button variant="outline" onClick={() => run(() => hrApi.duplicateWeek({ from: new Date(startsAt).toISOString(), to: new Date(new Date(startsAt).getTime() + 7 * 86400000).toISOString() }))}>Dupliquer la semaine</Button>
              <Button variant="outline" onClick={() => run(async () => setProposal(await hrApi.propose({})))}>Proposition automatique</Button>
            </div>
            <p className="text-xs text-muted-foreground">Glisser une vacation vers un agent. L’affectation est refusée côté serveur en cas de conflit impératif.</p>
          </Card>
          <div className="grid md:grid-cols-4 gap-3">
            <div className="md:col-span-3 space-y-2">
              {(view === 'vacants' ? vacants : visible).map((vacation) => (
                <Card
                  key={vacation.id}
                  className="p-3 text-sm cursor-grab"
                  draggable
                  onDragStart={() => setDragVacation(vacation.id)}
                  onClick={() => setSelected((current) => current.includes(vacation.id) ? current.filter((id) => id !== vacation.id) : [...current, vacation.id])}
                >
                  <p>{new Date(vacation.startsAt).toLocaleString('fr-FR')} → {new Date(vacation.endsAt).toLocaleString('fr-FR')}</p>
                  <p>Site {vacation.siteId} · poste {vacation.postId} · {vacation.planningStatus} · {(vacation.assignments || []).length}/{vacation.requiredHeadcount}</p>
                  {selected.includes(vacation.id) && <p className="text-xs">Sélectionnée</p>}
                  <div className="mt-2 flex gap-2">
                    <select className="border rounded-md px-2 py-1 text-xs" value={assignAgentId} onChange={(e) => setAssignAgentId(e.target.value)}>
                      <option value="">Agent</option>
                      {(catalog.data?.agents || []).map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                    </select>
                    <Button size="sm" variant="outline" onClick={() => run(() => hrApi.assign(vacation.id, { agent_id: assignAgentId || catalog.data?.agents?.[0]?.id }))}>Affecter</Button>
                  </div>
                </Card>
              ))}
            </div>
            <div className="space-y-2">
              {(catalog.data?.agents || agents.data || []).map((agent) => (
                <Card
                  key={agent.id}
                  className="p-3 text-sm"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => dragVacation && run(() => hrApi.assign(dragVacation, { agent_id: agent.id }))}
                >
                  {agent.name || agent.first_name || agent.email || agent.id}
                </Card>
              ))}
            </div>
          </div>
          {proposal && (
            <Card className="p-3 text-sm space-y-2">
              <p>Proposition non appliquée et non publiée. Postes non pourvus : {proposal.uncovered?.length || 0}</p>
              {(proposal.proposals || []).slice(0, 8).map((row) => (
                <div key={row.vacationId} className="flex justify-between gap-2">
                  <span>{row.vacationId} → {row.proposal.agentId} · {row.proposal.explanation}</span>
                  <Button size="sm" onClick={() => run(() => hrApi.applyProposal({ vacation_id: row.vacationId, agent_id: row.proposal.agentId }))}>Valider humainement</Button>
                </div>
              ))}
            </Card>
          )}
        </TabsContent>

        <TabsContent value="agents" className="space-y-2">
          {(catalog.data?.agents || agents.data || []).map((agent) => (
            <Card key={agent.id} className="p-3 text-sm flex justify-between">
              <span>{agent.name || agent.first_name || agent.email || agent.id}</span>
              <Button size="sm" variant="outline" onClick={() => run(async () => {
                const dossier = await hrApi.dossier(agent.id);
                setError(`Dossier ${agent.id} : ${dossier.contracts?.length || 0} contrat(s), salaire ${dossier.salary_visible ? 'visible' : 'masqué'}`);
              })}>Ouvrir le dossier</Button>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="contrats" className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <select className="border rounded-md px-3 py-2 text-sm" value={contractKind} onChange={(e) => setContractKind(e.target.value)}>
              <option value="cdi">CDI</option>
              <option value="cdd">CDD</option>
            </select>
            <Input value={rate} onChange={(e) => setRate(e.target.value)} className="max-w-[120px]" />
            <Button onClick={() => run(() => hrApi.createContract({
              agent_id: agentId || catalog.data?.agents?.[0]?.id || agents.data?.[0]?.id,
              kind: contractKind,
              time_mode: 'temps_plein',
              starts_on: new Date().toISOString(),
              hourly_rate_cents: Number(rate),
            }))}>Créer un contrat</Button>
          </div>
          {(contracts.data || []).map((row) => (
            <Card key={row.id} className="p-3 text-sm">
              {row.kind} · {row.timeMode} · {row.classification || 'classification à renseigner'} · {row.salary_hidden ? 'salaire masqué' : `${row.hourlyRateCents || '—'} centimes`}
              <Button size="sm" variant="outline" className="ml-2" onClick={() => run(() => hrApi.amendContract(row.id, { effective_from: new Date().toISOString(), hourly_rate_cents: Number(rate), reason: 'avenant local' }))}>Avenant</Button>
            </Card>
          ))}
          <p className="text-xs text-muted-foreground">Le module ne génère pas un contrat juridiquement conforme.</p>
        </TabsContent>

        <TabsContent value="qualifications" className="space-y-2">
          <Button onClick={() => run(() => hrApi.recordTraining({
            agent_id: agentId || catalog.data?.agents?.[0]?.id || agents.data?.[0]?.id,
            kind: 'APS',
            obtained_at: new Date().toISOString(),
            validity_rule: 'durée propre APS à valider',
          }))}>Enregistrer une formation déclarée</Button>
          <Button variant="outline" onClick={() => run(() => hrApi.recordCard({
            agent_id: agentId || catalog.data?.agents?.[0]?.id || agents.data?.[0]?.id,
            number: 'DECLAREE',
            declaration_status: 'declaree',
            verification_status: 'non_verifiee',
          }))}>Carte déclarée, non vérifiée CNAPS</Button>
        </TabsContent>

        <TabsContent value="echeances" className="space-y-2">
          {(rules.data?.catalog?.verified || []).map((rule) => (
            <Card key={rule.code} className="p-3 text-sm">{rule.article} · {rule.conditions} · {rule.validation}</Card>
          ))}
          {(rules.data?.catalog?.toValidate || []).map((rule) => (
            <Card key={rule.code} className="p-3 text-sm">{rule.code} · à valider · {rule.note}</Card>
          ))}
        </TabsContent>

        <TabsContent value="conges" className="space-y-2">
          <Button onClick={() => run(() => hrApi.requestLeave({
            agent_id: agentId || catalog.data?.agents?.[0]?.id || agents.data?.[0]?.id,
            starts_at: new Date().toISOString(),
            ends_at: new Date(Date.now() + 86400000).toISOString(),
            kind: 'conge',
          }))}>Demander un congé</Button>
          {(leaves.data || []).map((row) => (
            <Card key={row.id} className="p-3 text-sm flex justify-between">
              <span>{row.kind} · {row.status}</span>
              <Button size="sm" onClick={() => run(() => hrApi.decideLeave(row.id, { status: 'validee' }))}>Valider</Button>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="remplacements" className="space-y-2">
          {(replacements.data || []).map((row) => (
            <Card key={row.id} className="p-3 text-sm">{row.reason} · {row.status} · proposition ≠ confirmation</Card>
          ))}
        </TabsContent>

        <TabsContent value="temps" className="space-y-2">
          <p className="text-sm">Les heures réelles restent celles des sessions de service. Une pause n’est pas assimilée automatiquement à du temps non rémunéré. Une vacation de 12 heures n’est pas automatiquement conforme.</p>
        </TabsContent>

        <TabsContent value="feuilles" className="space-y-2">
          <Button onClick={() => run(() => hrApi.buildTimesheet({
            agent_id: agentId || catalog.data?.agents?.[0]?.id || agents.data?.[0]?.id,
            period_start: '2026-12-01T00:00:00.000Z',
            period_end: '2026-12-31T00:00:00.000Z',
          }))}>Construire une feuille</Button>
          {(timesheets.data || []).map((row) => (
            <Card key={row.id} className="p-3 text-sm flex justify-between">
              <span>Prévu {row.plannedMinutes} · réel {row.actualMinutes} · {row.status}</span>
              <Button size="sm" onClick={() => run(() => hrApi.validateTimesheet(row.id))}>Valider</Button>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="prepaie" className="space-y-2">
          <p className="text-sm">Préparation de paie uniquement. Aucun bulletin juridiquement validé. Aucune DSN. Aucune transmission réelle.</p>
          <Button onClick={() => run(() => hrApi.openPayroll({ starts_on: '2026-12-01T00:00:00.000Z', ends_on: '2026-12-31T00:00:00.000Z' }))}>Ouvrir une période</Button>
        </TabsContent>

        <TabsContent value="couts" className="space-y-2">
          <p className="text-sm">Coût estimé, distinct du coût comptable réel. Données préparées pour un futur lot de rentabilité.</p>
          <Button onClick={() => run(() => hrApi.estimateCost({ hourly_cost_cents: 1800, charges_rate: 0.42, agent_id: agentId || catalog.data?.agents?.[0]?.id || agents.data?.[0]?.id }))}>Enregistrer un coût estimé</Button>
        </TabsContent>
      </Tabs>
    </div>
  );
}
