import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Clock, AlertTriangle, Download, MapPin, Navigation,
  BookOpen, Bell, Lock, Phone, Mail, CreditCard, Building2,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { useCompany } from '@/lib/useCompany';
import { useGeolocation } from '@/lib/useGeolocation';
import { useFallDetection } from '@/lib/useFallDetection';
import PtiCheckOverlay from '@/components/agent/PtiCheckOverlay';
import { toast } from 'sonner';
import PriseDeServiceNFC from '@/components/agent/PriseDeServiceNFC';
import FinDeServicePhoto from '@/components/agent/FinDeServicePhoto';
import RondeNFC, { flushRondeOutbox } from '@/components/agent/RondeNFC';
import ServiceChrono from '@/components/agent/ServiceChrono';
import ServiceNonPlanifie from '@/components/agent/ServiceNonPlanifie';
import ServiceEnCours from '@/components/agent/ServiceEnCours';
import { normalizeDateKey, isMissionVisibleToAgent } from '@/lib/recurrenceExpand';
import { mergeAgentDroits, assignedSiteIds, accountDisplayName } from '@/lib/agentPortal';
import PlanningMapView from '@/components/planning/PlanningMapView';
import { canStartPlannedService, isServiceOverdue } from '@/lib/serviceStartRules';
import { clockingApi } from '@/api/clockingClient';
import { logbookApi } from '@/api/logbookClient';
import { markOfflineSynced, readOfflineQueue } from '@/lib/clockingOfflineQueue';
import { RUN_STATUS_META, resolveEmergencyTel, vacationRunStatus } from '@/lib/vacationStatus';
import { dialNumber } from '@/lib/ptiAlarm';
import PtiAgentPanel, { PtiWatchers } from '@/components/agent/PtiAgentPanel';
import { transmitPtiAlert, flushPtiOutbox, ptiOutbox } from '@/lib/ptiTransmit';
import { evaluateZone } from '@/lib/ptiRules';

const CATEGORY_CONFIG = {
  general: { label: 'Général', color: 'bg-gray-100 text-gray-700' },
  securite: { label: 'Sécurité', color: 'bg-blue-100 text-blue-700' },
  urgence: { label: 'Urgence', color: 'bg-red-100 text-red-700' },
  acces: { label: 'Accès', color: 'bg-amber-100 text-amber-700' },
  procedures: { label: 'Procédures', color: 'bg-purple-100 text-purple-700' },
  contacts: { label: 'Contacts', color: 'bg-green-100 text-green-700' },
};

function AccessDenied({ label }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <Lock className="w-12 h-12 text-muted-foreground/40 mb-3" />
      <p className="font-semibold text-muted-foreground">Accès non autorisé</p>
      <p className="text-sm text-muted-foreground/70 mt-1">Vous n'avez pas accès au module <strong>{label}</strong>. Contactez votre responsable.</p>
    </div>
  );
}

function MissionCard({ mission, today, trailing }) {
  const day = normalizeDateKey(mission.date);
  const dateObj = day ? new Date(`${day}T12:00:00`) : null;
  return (
    <Card className="p-4">
      <div className="flex items-center gap-4">
        <div className="text-center w-12 shrink-0">
          <p className="text-lg font-bold text-primary">{dateObj ? format(dateObj, 'd', { locale: fr }) : '—'}</p>
          <p className="text-xs text-muted-foreground uppercase">{dateObj ? format(dateObj, 'MMM', { locale: fr }) : ''}</p>
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate">{mission.title}</p>
          <p className="text-sm text-muted-foreground">{mission.site_name} • {mission.start_time} - {mission.end_time}</p>
        </div>
        {trailing || (
          <Badge variant="outline" className="shrink-0">
            {day === today ? "Aujourd'hui" : dateObj ? format(dateObj, 'EEE', { locale: fr }) : ''}
          </Badge>
        )}
      </div>
    </Card>
  );
}

export default function EspaceAgent() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'accueil';
  const activeTab = rawTab;
  const setActiveTab = (tab) => {
    if (tab === 'accueil') setSearchParams({});
    else setSearchParams({ tab });
  };
  const [showPriseForm, setShowPriseForm] = useState(false);
  const [showFinService, setShowFinService] = useState(false);
  const [selectedMission, setSelectedMission] = useState(null);
  const [showRondeDialog, setShowRondeDialog] = useState(false);
  const [selectedRonde, setSelectedRonde] = useState(null);
  const [selectedConsigne, setSelectedConsigne] = useState(null);
  const [showDemandeForm, setShowDemandeForm] = useState(false);
  const [demandeForm, setDemandeForm] = useState({ subject: '', message: '' });
  const [planDay, setPlanDay] = useState(() => new Date());
  const [ptiStatus, setPtiStatus] = useState(null);
  const [ptiLocalOn, setPtiLocalOn] = useState(true);
  const loggedPti = useRef(new Set());
  const [lastSeenConsignes, setLastSeenConsignes] = useState(() => {
    try { return JSON.parse(localStorage.getItem('last_seen_consignes') || '{}'); } catch { return {}; }
  });
  const { user, companyId } = useCompany();
  const qc = useQueryClient();
  const today = format(new Date(), 'yyyy-MM-dd');

  const { data: agentFiche } = useQuery({
    queryKey: ['ma_fiche_agent', user?.email, companyId],
    queryFn: async () => {
      const agents = await base44.entities.Agent.filter({ company_id: companyId });
      const byUser = agents.filter((a) => a.user_id && a.user_id === user?.id);
      if (byUser.length === 1) return byUser[0];
      if (byUser.length > 1) return null;
      const email = String(user?.email || '').toLowerCase();
      const byEmail = agents.filter((a) => String(a.email || '').toLowerCase() === email);
      return byEmail.length === 1 ? byEmail[0] : null;
    },
    enabled: !!companyId && !!user,
  });

  const droits = mergeAgentDroits(agentFiche);
  const agentName = accountDisplayName(user, agentFiche);
  const priseAgentId = agentFiche?.id || null;

  const { data: missions = [] } = useQuery({
    queryKey: ['missions', companyId, agentFiche?.id],
    queryFn: () => base44.entities.Mission.filter({ company_id: companyId }, '-date', 800),
    enabled: !!companyId,
  });
  const { data: sites = [] } = useQuery({
    queryKey: ['sites', companyId],
    queryFn: () => base44.entities.Site.filter({ company_id: companyId }),
    enabled: !!companyId,
  });
  const { data: settingsRows = [] } = useQuery({
    queryKey: ['company_settings', companyId],
    queryFn: () => base44.entities.CompanySettings.filter({ company_id: companyId }),
    enabled: !!companyId,
  });
  const companySettings = settingsRows[0] || {};
  const { data: services = [] } = useQuery({
    queryKey: ['prises_service', companyId],
    queryFn: () => base44.entities.PriseDeService.filter({ company_id: companyId }, '-date', 80),
    enabled: !!companyId,
  });
  const { data: rondes = [] } = useQuery({
    queryKey: ['rondes_agent', agentFiche?.id],
    queryFn: () => base44.entities.Ronde.filter({ company_id: companyId }),
    enabled: !!companyId && !!droits.acces_rondes,
  });
  const { data: mainCouranteData = [] } = useQuery({
    queryKey: ['mc_agent', companyId],
    queryFn: () => base44.entities.MainCourante.filter({ company_id: companyId }, '-date', 100),
    enabled: !!companyId && !!droits.acces_main_courante,
  });
  const { data: ecarts = [] } = useQuery({
    queryKey: ['ecarts_agent', user?.email, companyId],
    queryFn: () => base44.entities.PriseDeService.filter({ company_id: companyId }, '-date', 50),
    enabled: !!companyId && !!droits.acces_ecarts,
  });
  const { data: fiches = [] } = useQuery({
    queryKey: ['fiches_paie', companyId],
    queryFn: () => base44.entities.FicheDePaie.filter({ company_id: companyId }, '-year', 24),
    enabled: !!companyId && !!droits.acces_documents,
  });
  const { data: demandes = [] } = useQuery({
    queryKey: ['mes_demandes'],
    queryFn: () => base44.entities.Demande.filter({ from_type: 'agent', company_id: companyId }, '-created_date', 20),
    enabled: !!companyId && !!droits.acces_conges,
  });
  const { data: docs = [] } = useQuery({
    queryKey: ['mes_docs'],
    queryFn: () => base44.entities.Document.filter({ company_id: companyId }, '-created_date', 50),
    enabled: !!companyId && !!droits.acces_documents,
  });
  const { data: consignesRaw = [] } = useQuery({
    queryKey: ['cahier_consignes', companyId],
    queryFn: async () => {
      const [legacy, server] = await Promise.all([
        base44.entities.CahierConsignes.filter({ company_id: companyId, active: true }, '-updated_date', 100),
        logbookApi.instructions().catch(() => []),
      ]);
      const mapped = (server || []).map((row) => ({
        id: row.id,
        title: row.versions?.[row.versions.length - 1]?.title || 'Consigne',
        content: row.versions?.[row.versions.length - 1]?.body || '',
        site_id: row.siteId,
        category: row.urgent ? 'urgence' : 'general',
        priority: row.urgent ? 'critique' : 'normale',
        server: true,
      }));
      return [...mapped, ...legacy];
    },
    enabled: !!companyId && !!droits.acces_consignes,
  });

  const visibility = {
    agentId: agentFiche?.id,
    userId: user?.id,
    agentEmail: user?.email || agentFiche?.email,
    agentName,
    firstName: agentFiche?.first_name || user?.first_name,
    lastName: agentFiche?.last_name || user?.last_name,
  };

  const myMissions = useMemo(
    () => missions
      .filter((m) => isMissionVisibleToAgent(m, visibility))
      .sort((a, b) => `${normalizeDateKey(a.date)} ${a.start_time || ''}`.localeCompare(`${normalizeDateKey(b.date)} ${b.start_time || ''}`)),
    [missions, agentFiche?.id, user?.id, user?.email, agentName],
  );

  const todayMissions = myMissions.filter((m) => normalizeDateKey(m.date) === today);
  const futureMissions = myMissions.filter((m) => normalizeDateKey(m.date) >= today);
  const siteIdSet = assignedSiteIds({ missions: myMissions, sites, agentId: agentFiche?.id });
  const assignedSites = sites.filter((s) => siteIdSet.includes(s.id));
  const consignes = consignesRaw.filter((c) => !c.site_id || siteIdSet.includes(c.site_id));
  const currentService = services.find((s) => {
    const active = s.status === 'en_service' || s.clocking_status === 'open' || s.clocking_status === 'paused';
    if (!active) return false;
    return s.agent_id && s.agent_id === agentFiche?.id;
  });
  const pendingService = services.find((s) => (
    (s.clocking_status === 'pending' || s.clocking_status === 'derogation_pending' || s.status === 'refused')
    && s.agent_id
    && s.agent_id === agentFiche?.id
  ));

  const { data: currentSite } = useQuery({
    queryKey: ['site_geofence', currentService?.site_id],
    queryFn: () => base44.entities.Site.get(currentService.site_id),
    enabled: !!currentService?.site_id,
  });
  const clientId = currentSite?.client_id || currentService?.client_id;
  const { data: currentClient } = useQuery({
    queryKey: ['client_urgence', clientId],
    queryFn: () => base44.entities.Client.get(clientId),
    enabled: !!clientId,
  });

  const mcCreateMut = useMutation({ mutationFn: (data) => base44.entities.MainCourante.create(data) });
  const alerteMut = useMutation({ mutationFn: (data) => base44.entities.Alerte.create(data) });
  const demandeMut = useMutation({
    mutationFn: (data) => base44.entities.Demande.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mes_demandes'] });
      setShowDemandeForm(false);
      setDemandeForm({ subject: '', message: '' });
      toast.success('Demande envoyée à la société');
    },
  });

  const { data: ptiEffective } = useQuery({
    queryKey: ['pti-effective', companyId, priseAgentId, currentService?.site_id, currentService?.mission_id, currentSite?.geofence_radius],
    queryFn: () => base44.pti.effective({
      agent_id: priseAgentId,
      site_id: currentService?.site_id,
      mission_id: currentService?.mission_id,
      site_radius: currentSite?.geofence_radius,
    }),
    enabled: !!companyId && !!droits.acces_pti,
  });

  const ptiStatusRef = useRef(null);
  ptiStatusRef.current = ptiStatus;
  const protectionOn = !!currentService && droits.acces_pti && (ptiEffective?.imposed !== false || ptiLocalOn);

  const logPtiMainCourante = useCallback(async (item) => {
    if (!item || item.transmission_status !== 'received' || !currentService) return;
    if (loggedPti.current.has(item.client_event_id)) return;
    loggedPti.current.add(item.client_event_id);
    const payload = item.payload || {};
    const when = item.received_at ? new Date(item.received_at) : new Date();
    try {
      await mcCreateMut.mutateAsync({
      company_id: companyId,
      site_id: currentService.site_id,
      site_name: currentService.site_name,
      client_name: currentService.client_name,
      agent_id: priseAgentId,
      agent_name: agentName,
      mission_id: currentService.mission_id,
      service_id: currentService.id,
      date: format(when, 'yyyy-MM-dd'),
      time: format(when, 'HH:mm'),
      type: payload.type === 'sortie_zone' ? 'geofence' : 'pti_alerte',
      content: payload.detail || 'Alerte PTI reçue par le centre',
      latitude: payload.latitude,
      longitude: payload.longitude,
      severity: 'urgent',
    });
    } catch (err) {
      loggedPti.current.delete(item.client_event_id);
      throw err;
    }
  }, [currentService, companyId, priseAgentId, agentName, mcCreateMut]);

  const logPtiRef = useRef(logPtiMainCourante);
  logPtiRef.current = logPtiMainCourante;

  const { position, outsideZone, error: gpsError } = useGeolocation({
    active: !!currentService,
    agentId: user?.id,
    agentName,
    serviceId: currentService?.id,
    siteId: currentService?.site_id,
    siteName: currentService?.site_name,
    companyId,
    siteLatitude: currentSite?.latitude,
    siteLongitude: currentSite?.longitude,
    geofenceRadius: ptiEffective?.gps_radius_m ?? currentSite?.geofence_radius ?? 200,
  });

  const triggerPtiAlerte = useCallback(async (reason, ptiType = 'sos', extra = {}) => {
    const item = await transmitPtiAlert({
      type: ptiType,
      agent_id: priseAgentId,
      agent_name: agentName,
      mission_id: currentService?.mission_id || null,
      site_id: currentService?.site_id || null,
      site_name: currentService?.site_name || '',
      service_id: currentService?.id || null,
      occurred_at: new Date().toISOString(),
      latitude: position?.latitude ?? null,
      longitude: position?.longitude ?? null,
      accuracy_m: position?.accuracy ?? null,
      battery_level: extra.battery_level ?? ptiStatusRef.current?.batteryLevel ?? null,
      connection_state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online',
      detail: reason,
    });
    setPtiStatus((prev) => ({
      ...(prev || {}),
      pending: ptiOutbox().pending(),
      lastReceived: [...ptiOutbox().list()].reverse().find((row) => row.transmission_status === 'received') || prev?.lastReceived,
    }));
    if (!item || item.transmission_status !== 'received') {
      toast.error('Alerte en attente d’envoi. Le centre ne l’a pas encore reçue.');
      return item;
    }
    await logPtiRef.current?.(item);
    qc.invalidateQueries({ queryKey: ['alertes'] });
    toast.success('Alerte reçue et confirmée par le serveur');
    return item;
  }, [priseAgentId, agentName, currentService, position, qc]);

  const sendPtiRef = useRef(triggerPtiAlerte);
  sendPtiRef.current = triggerPtiAlerte;
  const zoneSinceRef = useRef(null);
  const zoneSentRef = useRef(0);
  const zonePrealert = ptiEffective?.zone_prealerte_sec ?? 30;
  const zoneEnabled = protectionOn && ptiEffective?.detections?.zone_gps !== false;
  const zoneRadius = ptiEffective?.gps_radius_m || 100;
  useEffect(() => {
    if (!zoneEnabled || !outsideZone) {
      zoneSinceRef.current = null;
      return undefined;
    }
    if (!zoneSinceRef.current) zoneSinceRef.current = Date.now();
    const delay = Math.max(0, zonePrealert * 1000 - (Date.now() - zoneSinceRef.current));
    const timer = setTimeout(() => {
      const decision = evaluateZone({
        outside: true,
        outsideSince: zoneSinceRef.current,
        now: Date.now(),
        prealertSec: zonePrealert,
      });
      if (decision.phase !== 'confirmed') return;
      if (Date.now() - zoneSentRef.current < 120000) return;
      zoneSentRef.current = Date.now();
      sendPtiRef.current?.(`Sortie de zone — rayon ${zoneRadius} m`, 'sortie_zone');
    }, delay);
    return () => clearTimeout(timer);
  }, [outsideZone, zoneEnabled, zonePrealert, zoneRadius]);

  useEffect(() => {
    let stopped = false;
    const sync = async () => {
      const before = new Set(ptiOutbox().list().filter((item) => item.transmission_status === 'received').map((item) => item.client_event_id));
      try { await flushPtiOutbox(); } catch { /* la file reste locale */ }
      if (stopped) return;
      const fresh = ptiOutbox().list().filter((item) => item.transmission_status === 'received' && !before.has(item.client_event_id));
      for (const item of fresh) {
        try { await logPtiRef.current?.(item); } catch { /* la main courante réessaiera */ }
      }
      setPtiStatus((prev) => ({
        ...(prev || {}),
        pending: ptiOutbox().pending(),
        lastReceived: [...ptiOutbox().list()].reverse().find((row) => row.transmission_status === 'received') || prev?.lastReceived,
      }));
    };
    sync();
    const id = setInterval(sync, 20000);
    window.addEventListener('online', sync);
    return () => {
      stopped = true;
      clearInterval(id);
      window.removeEventListener('online', sync);
    };
  }, []);

  const handlePtiAlerte = (reason) => {
    triggerPtiAlerte(reason || `SOS ${format(new Date(), 'HH:mm')}`, 'sos');
  };

  const fallEnabled = protectionOn && (ptiEffective?.detections?.chute !== false || ptiEffective?.detections?.perte_verticalite !== false);
  const { pending: fallPending, cancelLeft: fallCancelLeft, cancelFall, requestArm } = useFallDetection({
    active: fallEnabled,
    cancelSec: ptiEffective?.chute_annulation_sec || 20,
    confirmMs: (ptiEffective?.chute_confirmation_sec || 3) * 1000,
    onFallConfirmed: () => {
      const detections = ptiEffective?.detections || {};
      const kind = detections.chute ? 'chute' : 'perte_verticalite';
      triggerPtiAlerte(kind === 'chute' ? 'Chute confirmée' : 'Perte de verticalité confirmée', kind);
    },
  });

  useEffect(() => {
    if (currentService && droits.acces_pti) requestArm();
  }, [currentService?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const flushClocking = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      for (const item of readOfflineQueue().filter((row) => row.status === 'pending')) {
        try {
          const challenge = await clockingApi.challenge({
            site_id: item.payload.site_id,
            mission_id: item.payload.mission_id,
            post_id: item.payload.post_id,
            operation: 'start',
          });
          const created = await clockingApi.start({
            ...item.payload,
            challenge_id: challenge.challenge_id,
            nonce: challenge.nonce,
            idempotency_key: item.client_event_id,
            offline: true,
          });
          markOfflineSynced(item.client_event_id, created.confirmed ? 'confirmed' : (created.status || 'pending'));
        } catch {
          markOfflineSynced(item.client_event_id, 'refused');
        }
      }
    };
    flushClocking();
    window.addEventListener('online', flushClocking);
    return () => window.removeEventListener('online', flushClocking);
  }, []);

  useEffect(() => {
    const flush = () => flushRondeOutbox()
      .then((summary) => {
        if (summary.sent > 0) {
          qc.invalidateQueries({ queryKey: ['ronde_execs'] });
          qc.invalidateQueries({ queryKey: ['mc_service'] });
          qc.invalidateQueries({ queryKey: ['main_courante'] });
        }
      })
      .catch(() => {});
    flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [qc]);

  const agentSiteIds = siteIdSet;
  const mcFiltered = mainCouranteData.filter((mc) => agentSiteIds.includes(mc.site_id));
  const rondesFiltrees = rondes.filter((r) => r.status !== 'inactif' && agentSiteIds.includes(r.site_id));
  const checkpoints = rondesFiltrees.flatMap((r) => (r.checkpoints || []).map((cp) => ({
    ...cp,
    ronde_name: r.name,
    site_name: r.site_name,
    site_id: r.site_id,
  })));

  const newConsignes = consignes.filter((c) => {
    const lastSeen = lastSeenConsignes[c.id];
    if (!lastSeen) return true;
    return new Date(c.updated_date) > new Date(lastSeen);
  });

  const markConsignesRead = () => {
    const now = new Date().toISOString();
    const updated = { ...lastSeenConsignes };
    consignes.forEach((c) => { updated[c.id] = now; });
    setLastSeenConsignes(updated);
    localStorage.setItem('last_seen_consignes', JSON.stringify(updated));
  };

  const handleFinService = () => {
    if (!currentService) return;
    setShowFinService(true);
  };

  const startRonde = async (ronde) => {
    if (currentService && isServiceOverdue(currentService) && !currentService.prolongation_motif) {
      toast.error('Heure de fin dépassée : déclarez une prolongation avec motif avant de continuer.');
      setActiveTab('service');
      return;
    }
    const now = format(new Date(), 'HH:mm');
    await alerteMut.mutateAsync({
      company_id: companyId, type: 'debut_ronde', agent_id: priseAgentId, agent_name: agentName,
      site_id: ronde.site_id, site_name: ronde.site_name,
      message: `${agentName} a démarré la ronde "${ronde.name}" sur ${ronde.site_name} à ${now}`,
      date: today, time: now, severity: 'info',
    });
    await mcCreateMut.mutateAsync({
      company_id: companyId,
      site_id: ronde.site_id,
      site_name: ronde.site_name,
      client_name: currentService?.client_name,
      agent_id: priseAgentId,
      agent_name: agentName,
      mission_id: currentService?.mission_id,
      service_id: currentService?.id,
      date: today,
      time: now,
      type: 'debut_ronde',
      event_type: 'debut_ronde',
      content: `Début de ronde « ${ronde.name} » à ${now} — ${agentName}`,
      severity: 'normal',
    });
    qc.invalidateQueries({ queryKey: ['alertes'] });
    qc.invalidateQueries({ queryKey: ['mc_service'] });
    setSelectedRonde(ronde);
    setShowRondeDialog(true);
  };

  const openPrise = (mission) => {
    const check = canStartPlannedService(mission);
    if (!check.ok) {
      toast.error(check.reason);
      return;
    }
    setSelectedMission(mission);
    setShowPriseForm(true);
  };

  const agentDocs = docs.filter((d) => d.target_type === 'tous' || (d.target_type === 'agent' && d.target_id === user?.id));

  return (
    <div>
      {droits.acces_pti && (
        <PtiWatchers
          active={protectionOn && ptiEffective?.detections?.immobilite !== false}
          effective={ptiEffective}
          onAlert={(type, detail, extra) => triggerPtiAlerte(detail, type, extra)}
          onStatus={setPtiStatus}
        />
      )}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <div className="sticky z-20 -mx-3 sm:-mx-4 xl:-mx-8 px-3 sm:px-4 xl:px-8 bg-background/95 backdrop-blur border-b mb-4 top-0 overflow-x-auto tabs-scroll">
          <TabsList className="flex w-max min-w-full h-12 bg-transparent p-0 rounded-none justify-start gap-0 flex-nowrap">
            {[
              { value: 'accueil', label: 'Accueil', show: true },
              { value: 'pti', label: 'PTI', show: droits.acces_pti },
              { value: 'service', label: 'Service', show: droits.acces_services },
              { value: 'nonplanifie', label: 'Non planifié', show: droits.acces_service_non_planifie },
              { value: 'planning', label: 'Planning', show: droits.acces_planning },
              { value: 'rondes', label: 'Rondes', show: droits.acces_rondes },
              { value: 'checkpoints', label: 'Contrôles', show: droits.acces_points_controle },
              { value: 'maincourante', label: 'Main courante', show: droits.acces_main_courante },
              { value: 'ecarts', label: 'Écarts', show: droits.acces_ecarts },
              { value: 'consignes', label: 'Consignes', show: droits.acces_consignes, badge: newConsignes.length },
              { value: 'carte', label: 'Carte pro', show: droits.acces_carte_pro },
              { value: 'contact', label: 'Agence', show: droits.acces_contact_societe },
              { value: 'documents', label: 'Documents', show: droits.acces_documents },
              { value: 'demandes', label: 'Demandes', show: droits.acces_conges },
            ].filter((t) => t.show).map((t) => (
              <TabsTrigger
                key={t.value}
                value={t.value}
                className="relative shrink-0 rounded-none h-12 px-3.5 border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:text-foreground"
              >
                {t.label}
                {t.badge > 0 && (
                  <span className="ml-1 inline-flex w-4 h-4 bg-amber-500 text-white rounded-full text-[10px] items-center justify-center">{t.badge}</span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

      <div className="mb-4 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Bonjour {agentName || 'collaborateur'}</h1>
          <p className="text-muted-foreground mt-1 text-sm">Espace Agent</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {currentService && (
            <Badge className="gap-1 bg-green-600 text-white">
              <Clock className="w-3 h-3" />
              <ServiceChrono service={currentService} className="text-sm text-white" />
            </Badge>
          )}
          {newConsignes.length > 0 && droits.acces_consignes && (
            <Badge className="gap-1 bg-amber-500 text-white cursor-pointer" onClick={() => { setActiveTab('consignes'); markConsignesRead(); }}>
              <Bell className="w-3 h-3" /> {newConsignes.length} consigne(s)
            </Badge>
          )}
          {currentService && position && (
            <Badge className="gap-1 bg-green-500 text-white animate-pulse">
              <Navigation className="w-3 h-3" /> GPS actif
            </Badge>
          )}
          {outsideZone && (
            <Badge className="gap-1 bg-red-600 text-white">
              <MapPin className="w-3 h-3" /> Hors zone
            </Badge>
          )}
        </div>
      </div>

        <TabsContent value="accueil" className="space-y-4">
          {droits.acces_consignes && (
            <Card
              className={`p-4 cursor-pointer ${newConsignes.length > 0 ? 'border-amber-400 bg-amber-50' : 'border-border'}`}
              onClick={() => { setActiveTab('consignes'); markConsignesRead(); }}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold">
                  <BookOpen className="w-4 h-4" />
                  Cahier de consignes
                </div>
                {newConsignes.length > 0 ? (
                  <Badge className="bg-amber-500 text-white gap-1"><Bell className="w-3 h-3" />{newConsignes.length} nouvelle(s)</Badge>
                ) : (
                  <Badge variant="outline">{consignes.length} consigne(s)</Badge>
                )}
              </div>
              {newConsignes.length > 0 && (
                <div className="mt-2 space-y-1">
                  {newConsignes.slice(0, 3).map((c) => (
                    <p key={c.id} className="text-xs text-amber-800">• {c.title} — {c.site_name}</p>
                  ))}
                </div>
              )}
            </Card>
          )}

          {currentService && (
            <button type="button" className="w-full text-left" onClick={() => setActiveTab('service')}>
              <Card className="p-5 border-2 border-green-400 bg-green-50">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse" />
                      <span className="font-semibold text-green-700">En service — ouvrir le détail</span>
                    </div>
                    <p className="font-bold text-lg">{currentService.site_name}</p>
                    <p className="text-sm text-muted-foreground">Prise de service à {currentService.actual_start}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground mb-1">Temps écoulé</p>
                    <ServiceChrono service={currentService} className="text-green-800" />
                  </div>
                </div>
              </Card>
            </button>
          )}

          <div className="-mx-3 sm:-mx-4 xl:mx-0">
            <PlanningMapView
              compact
              missions={myMissions}
              prises={services}
              sites={sites}
              selected={planDay}
              onSelectDay={setPlanDay}
              currentService={currentService}
              onOpenMission={(m, meta) => {
                if (meta?.enCours) { setActiveTab('service'); return; }
                if (normalizeDateKey(m.date) === today && droits.acces_services && !currentService) openPrise(m);
                else if (droits.acces_planning) setActiveTab('planning');
              }}
            />
          </div>

        </TabsContent>

        <TabsContent value="service" className="space-y-4">
          {!droits.acces_services ? <AccessDenied label="Services" /> : (
            <>
              {pendingService && !currentService && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                  <p className="font-semibold">
                    {pendingService.clocking_status === 'refused' || pendingService.status === 'refused'
                      ? 'Service refusé'
                      : pendingService.clocking_status === 'derogation_pending'
                        ? 'Dérogation en attente'
                        : 'Demande en attente'}
                  </p>
                  <p>{pendingService.refusal_reason || 'Le serveur n’a pas confirmé la prise de service.'}</p>
                  <p className="text-xs mt-1">Une demande hors connexion n’est pas un service confirmé.</p>
                </div>
              )}
              {currentService && (
                <ServiceEnCours
                  service={currentService}
                  mission={myMissions.find((m) => m.id === currentService.mission_id) || todayMissions[0]}
                  site={currentSite}
                  client={currentClient}
                  rondes={rondesFiltrees}
                  companyId={companyId}
                  agentId={priseAgentId}
                  agentName={agentName}
                  onStartRonde={startRonde}
                  onFinService={handleFinService}
                />
              )}
              <div className="space-y-3">
                {!currentService && <h2 className="text-lg font-semibold">Vacations du jour</h2>}
                {currentService && todayMissions.some((m) => m.id !== currentService.mission_id) && (
                  <h3 className="text-sm font-semibold text-muted-foreground">Autres vacations du jour</h3>
                )}
                {todayMissions.length === 0 && !currentService && (
                  <p className="text-muted-foreground text-sm">Aucune vacation assignée aujourd'hui.</p>
                )}
                {todayMissions.filter((m) => !currentService || m.id !== currentService.mission_id).map((m) => {
                  const prise = services.find((s) => s.mission_id === m.id);
                  const status = vacationRunStatus(prise);
                  const meta = RUN_STATUS_META[status];
                  const check = canStartPlannedService(m);
                  return (
                    <Card key={m.id} className="p-4 space-y-2">
                      <div className="flex flex-wrap gap-2">
                        <Badge className="bg-emerald-500 text-white">Planifié</Badge>
                        <Badge className={meta.className}>{meta.label}</Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">Le {format(new Date(`${normalizeDateKey(m.date)}T12:00:00`), 'dd/MM/yyyy')} de {m.start_time} à {m.end_time}</p>
                      <p className="font-bold">{m.site_name}</p>
                      {m.site_address && <p className="text-sm text-muted-foreground">{m.site_address}</p>}
                      {status === 'en_attente' && !currentService && (
                        <Button onClick={() => openPrise(m)} className="gap-2" disabled={!check.ok}>
                          <Clock className="w-4 h-4" /> {check.ok ? 'Prendre le service' : check.tooLate ? 'Hors horaires' : `Dès ${m.start_time}`}
                        </Button>
                      )}
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="nonplanifie">
          {!droits.acces_service_non_planifie ? <AccessDenied label="Service non planifié" /> : (
            currentService ? (
              <Card className="p-5">
                <p className="font-medium">Un service est déjà en cours.</p>
                <p className="text-sm text-muted-foreground mt-1">Terminez-le avant d’en commencer un autre.</p>
                <ServiceChrono service={currentService} className="mt-3" />
              </Card>
            ) : (
              <ServiceNonPlanifie sites={assignedSites.length ? assignedSites : sites} onStart={openPrise} />
            )
          )}
        </TabsContent>

        <TabsContent value="planning">
          {!droits.acces_planning ? <AccessDenied label="Planning" /> : (
            <>
              <h2 className="text-lg font-semibold mb-4">Mes vacations actuelles et futures</h2>
              <div className="space-y-3">
                {futureMissions.map((m) => (
                  <MissionCard
                    key={m.id}
                    mission={m}
                    today={today}
                    trailing={droits.acces_services && normalizeDateKey(m.date) === today && !currentService && canStartPlannedService(m).ok ? (
                      <Button size="sm" onClick={() => openPrise(m)}>Pointer</Button>
                    ) : null}
                  />
                ))}
                {futureMissions.length === 0 && <p className="text-muted-foreground text-sm">Aucune vacation à venir.</p>}
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="rondes" className="space-y-4">
          {!droits.acces_rondes ? <AccessDenied label="Rondes" /> : (
            <>
              <h2 className="text-lg font-semibold">Rondes de mes sites</h2>
              <Card className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">Ronde libre</p>
                    <p className="text-sm text-muted-foreground">Sans badge ni parcours : contrôles, observations, anomalies{currentService?.site_name ? ` • ${currentService.site_name}` : ''}</p>
                  </div>
                  <Button
                    variant="outline"
                    className="gap-2"
                    onClick={() => {
                      const site = sites.find((item) => item.id === currentService?.site_id) || sites.find((item) => agentSiteIds.includes(item.id));
                      startRonde({
                        id: `libre-${site?.id || 'site'}`,
                        libre: true,
                        name: 'Ronde libre',
                        site_id: site?.id || '',
                        site_name: site?.name || '',
                        client_id: site?.client_id || '',
                        client_name: site?.client_name || '',
                        checkpoints: [],
                      });
                    }}
                  >
                    <MapPin className="w-4 h-4" /> Démarrer
                  </Button>
                </div>
              </Card>
              {rondesFiltrees.length === 0 && <p className="text-muted-foreground text-sm">Aucune ronde configurée sur vos sites.</p>}
              {rondesFiltrees.map((ronde) => (
                <Card key={ronde.id} className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-semibold">{ronde.name}</p>
                      <p className="text-sm text-muted-foreground">{ronde.site_name} • {(ronde.checkpoints || []).length} points</p>
                    </div>
                    <Button onClick={() => startRonde(ronde)} className="gap-2">
                      <MapPin className="w-4 h-4" /> Démarrer
                    </Button>
                  </div>
                </Card>
              ))}
            </>
          )}
        </TabsContent>

        <TabsContent value="checkpoints" className="space-y-4">
          {!droits.acces_points_controle ? <AccessDenied label="Points de contrôle" /> : (
            <>
              <h2 className="text-lg font-semibold">Points de contrôle de mes sites</h2>
              {checkpoints.length === 0 && <p className="text-muted-foreground text-sm">Aucun point de contrôle sur vos sites.</p>}
              {checkpoints.map((cp, i) => (
                <Card key={`${cp.id || cp.name}-${i}`} className="p-4">
                  <p className="font-medium">{cp.name}</p>
                  <p className="text-sm text-muted-foreground">{cp.site_name} • {cp.ronde_name}</p>
                  {cp.description && <p className="text-xs text-muted-foreground mt-1">{cp.description}</p>}
                </Card>
              ))}
            </>
          )}
        </TabsContent>

        <TabsContent value="maincourante" className="space-y-4">
          {!droits.acces_main_courante ? <AccessDenied label="Main courante" /> : (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Main courante de mes sites</h2>
                <Badge variant="outline">{mcFiltered.length} entrées</Badge>
              </div>
              {mcFiltered.length === 0 ? (
                <p className="text-muted-foreground text-sm">Aucune entrée pour vos sites.</p>
              ) : (
                <div className="space-y-3">
                  {mcFiltered.slice(0, 50).map((entry) => (
                    <Card key={entry.id} className={`p-3 ${entry.severity === 'urgent' ? 'border-l-4 border-l-red-500' : entry.severity === 'attention' ? 'border-l-4 border-l-amber-400' : ''}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <Badge variant="outline" className="text-xs">{entry.type}</Badge>
                            <span className="text-xs text-muted-foreground">{entry.site_name}</span>
                            {entry.agent_name && <span className="text-xs text-muted-foreground">• {entry.agent_name}</span>}
                          </div>
                          <p className="text-sm">{entry.content}</p>
                          <p className="text-xs text-muted-foreground mt-1">{entry.date} {entry.time && `à ${entry.time}`}</p>
                        </div>
                        {entry.severity === 'urgent' && <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="ecarts" className="space-y-4">
          {!droits.acces_ecarts ? <AccessDenied label="Écarts horaires" /> : (
            <>
              <h2 className="text-lg font-semibold">Mes services récents</h2>
              {ecarts.length === 0 ? (
                <p className="text-muted-foreground text-sm">Aucun service enregistré.</p>
              ) : (
                <div className="space-y-3">
                  {ecarts.slice(0, 20).map((s) => {
                    const mission = missions.find((m) => m.id === s.mission_id);
                    const ecartMin = mission && s.actual_start && s.actual_end
                      ? Math.round((new Date(`2000-01-01T${s.actual_end}`) - new Date(`2000-01-01T${s.actual_start}`)) / 60000)
                        - Math.round((new Date(`2000-01-01T${mission.end_time}`) - new Date(`2000-01-01T${mission.start_time}`)) / 60000)
                      : null;
                    return (
                      <Card key={s.id} className="p-4">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="font-medium text-sm">{s.site_name}</p>
                            <p className="text-xs text-muted-foreground">{s.date} • {s.actual_start} - {s.actual_end || '…'}</p>
                          </div>
                          {ecartMin !== null && (
                            <Badge className={ecartMin > 5 ? 'bg-red-100 text-red-700' : ecartMin < -5 ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}>
                              {ecartMin > 0 ? `+${ecartMin}` : ecartMin} min
                            </Badge>
                          )}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="consignes" className="space-y-4">
          {!droits.acces_consignes ? <AccessDenied label="Consignes" /> : (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold flex items-center gap-2"><BookOpen className="w-5 h-5" />Cahier de consignes</h2>
                {newConsignes.length > 0 && (
                  <Badge className="bg-amber-500 text-white gap-1"><Bell className="w-3 h-3" />{newConsignes.length} nouveau(x)</Badge>
                )}
              </div>
              {consignes.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucune consigne sur vos sites.</p>
              ) : (
                consignes.map((c) => {
                  const cat = CATEGORY_CONFIG[c.category] || CATEGORY_CONFIG.general;
                  const isNew = newConsignes.some((n) => n.id === c.id);
                  return (
                    <Card
                      key={c.id}
                      className={`p-4 cursor-pointer hover:shadow-md transition-shadow ${c.priority === 'critique' ? 'border-l-4 border-l-red-500' : c.priority === 'importante' ? 'border-l-4 border-l-amber-400' : ''} ${isNew ? 'bg-amber-50/50' : ''}`}
                      onClick={() => { setSelectedConsigne(c); markConsignesRead(); }}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <p className="font-semibold text-sm">{c.title}</p>
                        <div className="flex items-center gap-2">
                          {isNew && <Badge className="bg-amber-500 text-white text-xs">Nouveau</Badge>}
                          <Badge className={`text-xs ${cat.color}`}>{cat.label}</Badge>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground mb-1">{c.site_name}</p>
                      <p className="text-sm line-clamp-2 text-muted-foreground">{c.content}</p>
                      <Button
                        size="sm"
                        className="mt-2"
                        onClick={async (event) => {
                          event.stopPropagation();
                          try {
                            await logbookApi.ackInstruction(c.id, {});
                            toast.success('Accusé de lecture enregistré côté serveur');
                          } catch (error) {
                            toast.error(error.message || 'Accusé serveur impossible');
                          }
                        }}
                      >
                        Accuser lecture
                      </Button>
                    </Card>
                  );
                })
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="carte">
          {!droits.acces_carte_pro ? <AccessDenied label="Carte professionnelle" /> : (
            <Card className="p-6 max-w-lg mx-auto border-2">
              <div className="flex items-center gap-4 mb-6">
                {companySettings.logo_url ? (
                  <img src={companySettings.logo_url} alt="" className="w-16 h-16 object-contain rounded-xl bg-white border p-1" />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-primary/10 flex items-center justify-center"><Building2 className="w-7 h-7 text-primary" /></div>
                )}
                <div>
                  <p className="font-bold leading-tight">{companySettings.company_name || 'Société de sécurité'}</p>
                  {companySettings.cnaps_number && <p className="text-xs text-muted-foreground">CNAPS {companySettings.cnaps_number}</p>}
                </div>
              </div>
              <div className="flex items-center gap-4 mb-4">
                {agentFiche?.photo_url ? (
                  <img src={agentFiche.photo_url} alt="" className="w-20 h-20 rounded-full object-cover border" />
                ) : (
                  <div className="w-20 h-20 rounded-full bg-muted flex items-center justify-center text-xl font-bold">
                    {(agentFiche?.first_name?.[0] || agentName?.[0] || 'A').toUpperCase()}
                  </div>
                )}
                <div>
                  <p className="text-lg font-bold">{agentFiche ? `${agentFiche.last_name || ''} ${agentFiche.first_name || ''}`.trim() : agentName}</p>
                  <p className="text-sm text-muted-foreground">{agentFiche?.fonction || 'Agent de sécurité'}</p>
                </div>
              </div>
              <div className="space-y-2 text-sm">
                <p className="flex items-center gap-2"><CreditCard className="w-4 h-4" /> Carte pro : <strong>{agentFiche?.card_number || '—'}</strong></p>
                <p>Validité : <strong>{agentFiche?.card_expiry || '—'}</strong></p>
                {companySettings.address && <p className="text-muted-foreground">{companySettings.address} {companySettings.postal_code} {companySettings.city}</p>}
                {companySettings.phone && <p className="flex items-center gap-2"><Phone className="w-4 h-4" />{companySettings.phone}</p>}
              </div>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="contact">
          {!droits.acces_contact_societe ? <AccessDenied label="Contact société" /> : (
            <Card className="p-6 space-y-3">
              <h2 className="text-lg font-semibold">Contacter mon agence</h2>
              <p className="font-bold">{companySettings.company_name || 'Société de sécurité'}</p>
              {companySettings.address && (
                <p className="text-sm text-muted-foreground flex items-start gap-2">
                  <MapPin className="w-4 h-4 mt-0.5" />
                  {companySettings.address}{companySettings.postal_code ? `, ${companySettings.postal_code}` : ''} {companySettings.city || ''}
                </p>
              )}
              {companySettings.phone && (
                <a href={`tel:${companySettings.phone}`} className="flex items-center gap-2 text-primary font-medium">
                  <Phone className="w-4 h-4" /> {companySettings.phone}
                </a>
              )}
              {companySettings.email && (
                <a href={`mailto:${companySettings.email}`} className="flex items-center gap-2 text-primary font-medium">
                  <Mail className="w-4 h-4" /> {companySettings.email}
                </a>
              )}
              {companySettings.website && <p className="text-sm text-muted-foreground">{companySettings.website}</p>}
            </Card>
          )}
        </TabsContent>

        <TabsContent value="documents">
          {!droits.acces_documents ? <AccessDenied label="Documents" /> : (
            <>
              <h2 className="text-lg font-semibold mb-4">Mes documents</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {agentDocs.map((doc) => (
                  <Card key={doc.id} className="p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-sm">{doc.name}</p>
                        <p className="text-xs text-muted-foreground">{doc.type} • {doc.date}</p>
                      </div>
                      {doc.file_url && (
                        <a href={doc.file_url} target="_blank" rel="noopener noreferrer">
                          <Button variant="outline" size="sm" className="gap-2"><Download className="w-3.5 h-3.5" />Ouvrir</Button>
                        </a>
                      )}
                    </div>
                  </Card>
                ))}
                {fiches.map((fiche) => (
                  <Card key={fiche.id} className="p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-sm">Fiche de paie - {fiche.period}</p>
                        {fiche.net_amount && <p className="text-xs text-muted-foreground">Net : {fiche.net_amount.toLocaleString('fr-FR')} €</p>}
                      </div>
                      {fiche.file_url && (
                        <a href={fiche.file_url} target="_blank" rel="noopener noreferrer">
                          <Button variant="outline" size="sm" className="gap-2"><Download className="w-3.5 h-3.5" />PDF</Button>
                        </a>
                      )}
                    </div>
                  </Card>
                ))}
                {agentDocs.length === 0 && fiches.length === 0 && <p className="text-muted-foreground text-sm col-span-2">Aucun document disponible.</p>}
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="demandes">
          {!droits.acces_conges ? <AccessDenied label="Demandes à la société" /> : (
            <>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold">Mes demandes à la société</h2>
                <Button size="sm" onClick={() => setShowDemandeForm(true)}>+ Nouvelle demande</Button>
              </div>
              <div className="space-y-3">
                {demandes.map((d) => (
                  <Card key={d.id} className="p-4">
                    <p className="font-medium text-sm">{d.subject}</p>
                    <p className="text-xs text-muted-foreground mt-1">{d.message?.slice(0, 100)}</p>
                    {d.response && (
                      <div className="mt-2 p-2 rounded bg-primary/5 border border-primary/20">
                        <p className="text-xs font-semibold text-primary">Réponse :</p>
                        <p className="text-xs mt-1">{d.response}</p>
                      </div>
                    )}
                    <Badge variant="outline" className="text-xs mt-2">{d.status}</Badge>
                  </Card>
                ))}
                {demandes.length === 0 && <p className="text-muted-foreground text-sm">Aucune demande.</p>}
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="pti">
          {!droits.acces_pti ? <AccessDenied label="PTI" /> : (
            <PtiAgentPanel
              active={protectionOn}
              effective={ptiEffective}
              imposed={ptiEffective?.imposed !== false}
              locallyEnabled={ptiLocalOn}
              onToggleLocal={setPtiLocalOn}
              position={position}
              gpsError={gpsError}
              status={ptiStatus}
              onSos={() => {
                if (ptiEffective?.detections?.sos === false) {
                  toast.error('Le SOS est coupé pour ce profil');
                  return;
                }
                triggerPtiAlerte(`SOS ${format(new Date(), 'HH:mm')}`, 'sos');
              }}
            />
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={showDemandeForm} onOpenChange={setShowDemandeForm}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Demande à la société</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Objet</Label>
              <Input value={demandeForm.subject} onChange={(e) => setDemandeForm((f) => ({ ...f, subject: e.target.value }))} placeholder="Congé, matériel, information…" />
            </div>
            <div>
              <Label>Message</Label>
              <Textarea rows={4} value={demandeForm.message} onChange={(e) => setDemandeForm((f) => ({ ...f, message: e.target.value }))} />
            </div>
            <Button
              className="w-full"
              disabled={!demandeForm.subject.trim() || !demandeForm.message.trim() || demandeMut.isPending}
              onClick={() => demandeMut.mutate({
                company_id: companyId,
                from_type: 'agent',
                from_id: priseAgentId,
                from_name: agentName,
                subject: demandeForm.subject.trim(),
                message: demandeForm.message.trim(),
                priority: 'normale',
                status: 'nouvelle',
              })}
            >
              Envoyer
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <PtiCheckOverlay
        open={!!currentService && droits.acces_pti && !showPriseForm && !showFinService && fallPending}
        fallCancelLeft={fallCancelLeft}
        onSos={() => {
          const tel = resolveEmergencyTel(currentClient, currentSite);
          const dialed = dialNumber(tel);
          cancelFall();
          handlePtiAlerte(`⚠️ ALERTE PTI SOS à ${format(new Date(), 'HH:mm')}`);
          if (!dialed) toast.error('Aucun numéro d’urgence sur la fiche client.');
        }}
        onCancelFall={cancelFall}
      />

      <Dialog open={showPriseForm && !!selectedMission} onOpenChange={() => { setShowPriseForm(false); setSelectedMission(null); }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Prise de service</DialogTitle>
            <p className="text-sm text-muted-foreground">{selectedMission?.site_name}</p>
          </DialogHeader>
          {selectedMission && (
            <PriseDeServiceNFC
              mission={selectedMission}
              companyId={companyId}
              agentId={priseAgentId}
              agentName={agentName}
              onSuccess={() => { setShowPriseForm(false); setSelectedMission(null); qc.invalidateQueries({ queryKey: ['prises_service'] }); requestArm(); }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showFinService && !!currentService} onOpenChange={(open) => { if (!open) setShowFinService(false); }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Terminer le service</DialogTitle></DialogHeader>
          {currentService && (
            <FinDeServicePhoto
              service={currentService}
              companyId={companyId}
              agentId={priseAgentId}
              agentName={agentName}
              onSuccess={() => {
                setShowFinService(false);
                qc.invalidateQueries({ queryKey: ['prises_service'] });
                qc.invalidateQueries({ queryKey: ['alertes'] });
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showRondeDialog && !!selectedRonde} onOpenChange={() => { setShowRondeDialog(false); setSelectedRonde(null); }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Ronde en cours</DialogTitle></DialogHeader>
          {selectedRonde && (
            <RondeNFC
              ronde={selectedRonde}
              currentService={currentService}
              companyId={companyId}
              agentId={priseAgentId}
              agentName={agentName}
              onFinish={() => {
                setShowRondeDialog(false);
                setSelectedRonde(null);
                qc.invalidateQueries({ queryKey: ['ronde_execs'] });
                qc.invalidateQueries({ queryKey: ['mc_service'] });
                qc.invalidateQueries({ queryKey: ['main_courante'] });
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!selectedConsigne} onOpenChange={() => setSelectedConsigne(null)}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selectedConsigne?.title}</DialogTitle>
            <p className="text-sm text-muted-foreground">{selectedConsigne?.site_name}</p>
          </DialogHeader>
          {selectedConsigne && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <Badge className={CATEGORY_CONFIG[selectedConsigne.category]?.color}>{CATEGORY_CONFIG[selectedConsigne.category]?.label}</Badge>
                {selectedConsigne.priority !== 'normale' && (
                  <Badge className={selectedConsigne.priority === 'critique' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}>
                    {selectedConsigne.priority === 'critique' ? 'Critique' : 'Importante'}
                  </Badge>
                )}
              </div>
              <div className="p-4 bg-muted/30 rounded-xl">
                <p className="text-sm whitespace-pre-wrap">{selectedConsigne.content}</p>
              </div>
              <p className="text-xs text-muted-foreground">
                Dernière mise à jour : {selectedConsigne.updated_date && format(new Date(selectedConsigne.updated_date), 'dd/MM/yyyy à HH:mm', { locale: fr })}
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
