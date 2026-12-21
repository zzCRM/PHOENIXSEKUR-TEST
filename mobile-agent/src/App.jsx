import React, { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { enqueue, listQueue, markQueue, dueItems, backoff } from './offlineQueue.js';
import { enqueueCritical, listCriticalQueue, markCritical, pendingCritical } from './ptiCriticalQueue.js';
import { getSecure, removeSecure, setSecure } from './secureStore.js';
import {
  checkRevokedPermissions,
  platformInfo,
  readGps,
  readNfc,
  registerPush,
  scanQr,
  startBackgroundGps,
  stopBackgroundGps,
  takePhoto,
  trackingLimitations,
  watchMotion,
} from './nativeBridge.js';

const TABS = [
  ['home', 'Accueil'],
  ['service', 'Service'],
  ['rounds', 'Rondes'],
  ['logbook', 'Journal'],
  ['pti', 'SOS'],
  ['more', 'Plus'],
];

function Status({ children, tone }) {
  return <span className={`badge ${tone || ''}`}>{children}</span>;
}

export default function App() {
  const [apiUrl, setApiUrl] = useState('http://127.0.0.1:3015');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [session, setSession] = useState(null);
  const [boot, setBoot] = useState(null);
  const [tab, setTab] = useState('home');
  const [more, setMore] = useState('planning');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [proofs, setProofs] = useState({});
  const [queue, setQueue] = useState([]);
  const [watcherId, setWatcherId] = useState(null);
  const [protection, setProtection] = useState(null);
  const [sosState, setSosState] = useState('inactif');
  const info = useMemo(() => platformInfo(), []);

  async function refresh() {
    const data = await api(apiUrl, '/api/mobile/bootstrap');
    setBoot(data);
    setQueue(listQueue());
    await reconcileTracking(data);
    if (data?.session?.expires_at && new Date(data.session.refresh_before || data.session.expires_at) <= new Date()) {
      const renewed = await api(apiUrl, '/api/mobile/refresh', { method: 'POST', body: {} });
      await setSecure('phoenix_mobile_token', renewed.access_token);
    }
    await api(apiUrl, '/api/mobile/heartbeat', {
      method: 'POST',
      body: {
        device_id: data?.session ? undefined : undefined,
        app_version: '0.6.0',
        session_id: data?.service?.id || null,
        gps_tracking: data?.tracking?.enabled ? 'actif' : 'arrete',
        pending_events: listQueue().filter((row) => ['enregistre_localement', 'en_attente'].includes(row.status)).length,
        sync_state: 'local',
      },
    }).catch(() => null);
    if (!data?.service && data?.last_closed_service?.tracking_stopped && watcherId) {
      await stopBackgroundGps(watcherId).catch(() => null);
      setWatcherId(null);
      setMessage('Service clos. Collecte GPS arrêtée après réconciliation serveur.');
    }
  }

  async function reconcileTracking(data) {
    const enabled = data?.tracking?.enabled === true;
    if (!enabled && watcherId) {
      await stopBackgroundGps(watcherId).catch(() => null);
      setWatcherId(null);
    }
    if (enabled && !watcherId && data.service?.id) {
      try {
        const id = await startBackgroundGps(async (location) => {
          if (!location) return;
          await api(apiUrl, `/api/clocking/${data.service.id}/positions`, {
            method: 'POST',
            body: {
              latitude: location.latitude,
              longitude: location.longitude,
              accuracy_m: location.accuracy,
              captured_at: new Date(location.time || Date.now()).toISOString(),
              mocked: location.simulated === true,
            },
          }).catch(() => null);
        });
        setWatcherId(id);
      } catch {
        setMessage('Suivi arrière-plan non démarré. Le serveur reste l’autorité.');
      }
    }
  }

  async function login(event) {
    event.preventDefault();
    setError('');
    try {
      const result = await api(apiUrl, '/api/mobile/login', {
        method: 'POST',
        body: { email, password, platform: info.platform, device_label: info.native ? 'appareil-natif' : 'navigateur-test' },
      });
      await setSecure('phoenix_mobile_token', result.access_token);
      await setSecure('phoenix_mobile_api', apiUrl);
      await setSecure('phoenix_mobile_device', result.device_id);
      setPassword('');
      setSession(result);
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  async function logout() {
    await api(apiUrl, '/api/mobile/logout', { method: 'POST', body: {} }).catch(() => null);
    if (watcherId) await stopBackgroundGps(watcherId).catch(() => null);
    await removeSecure('phoenix_mobile_token');
    setSession(null);
    setBoot(null);
    setWatcherId(null);
  }

  async function flushQueue() {
    for (const item of dueItems()) {
      markQueue(item.id, 'en_attente');
      try {
        if (item.kind === 'logbook') {
          await api(apiUrl, '/api/logbook/events', { method: 'POST', body: item.payload });
        }
        markQueue(item.id, 'confirme', { received_at: new Date().toISOString() });
      } catch (err) {
        const attempts = (item.attempts || 0) + 1;
        markQueue(item.id, err.status >= 400 && err.status < 500 ? 'refuse' : 'en_attente', {
          attempts,
          next_attempt_at: Date.now() + backoff(attempts),
          reason: err.message,
        });
      }
    }
    setQueue(listQueue());
  }

  useEffect(() => {
    (async () => {
      const token = await getSecure('phoenix_mobile_token');
      const savedUrl = await getSecure('phoenix_mobile_api');
      if (savedUrl) setApiUrl(savedUrl);
      if (token) {
        setSession({ access_token: token });
        try { await refresh(); } catch { await logout(); }
      }
    })();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => { flushQueue().catch(() => null); }, 15000);
    return () => clearInterval(timer);
  });

  if (!session) {
    return (
      <div className="app">
        <div className="card">
          <h1>Phoenix Sekur</h1>
          <p>Espace agent mobile. Environnement de test uniquement.</p>
          <form onSubmit={login}>
            <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} placeholder="URL API de test" autoComplete="off" />
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email agent" autoComplete="username" />
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mot de passe" autoComplete="current-password" />
            <button className="btn" type="submit">Connexion</button>
          </form>
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    );
  }

  const service = boot?.service;
  const confirmed = service?.confirmed === true;

  return (
    <div className="app">
      {tab === 'home' && (
        <>
          <div className="card">
            <h1>Accueil</h1>
            <p>{boot?.agent?.name || boot?.user?.email}</p>
            <Status>{confirmed ? `Service ${service.status}` : 'Aucun service confirmé'}</Status>
            <p>Le serveur reste l’autorité. Une action locale n’est jamais une validation officielle.</p>
            <p>Suivi : {boot?.tracking?.enabled ? 'autorisé par le serveur' : 'arrêté'}</p>
            <button className="btn secondary" onClick={async () => {
              const permissions = await checkRevokedPermissions().catch(() => ({ revoked: true }));
              if (permissions.revoked && watcherId) {
                await stopBackgroundGps(watcherId).catch(() => null);
                setWatcherId(null);
                setMessage('Permission révoquée : collecte locale arrêtée.');
              } else {
                setMessage('Permissions locales contrôlées. Le serveur reste l’autorité.');
              }
            }}>Contrôler les permissions</button>
          </div>
          <div className="card">
            <h2>File hors connexion</h2>
            {queue.length === 0 && <p>Aucun élément en file.</p>}
            {queue.map((item) => <p key={item.id}>{item.kind} · {item.status}{item.status === 'expire' ? ' · non transmis' : ''}</p>)}
            <button className="btn secondary" onClick={flushQueue}>Synchroniser</button>
          </div>
        </>
      )}

      {tab === 'service' && (
        <div className="card">
          <h1>Service</h1>
          <p>Statut serveur : {service?.status || 'aucun'}</p>
          <p>Confirmé : {confirmed ? 'oui' : 'non'}</p>
          <p>Preuves exigées : GPS {boot?.proofs?.gpsRequired ? 'oui' : 'non'} · NFC {boot?.proofs?.nfcRequired ? 'oui' : 'non'} · QR {boot?.proofs?.qrRequired ? 'oui' : 'non'} · photo {boot?.proofs?.photoRequired ? 'oui' : 'non'}</p>
          <p>Consigne obligatoire : {boot?.proofs?.requireInstructionAck ? 'oui' : 'non'}</p>
          <p>Statut local des preuves : GPS {proofs.latitude ? 'lu' : 'absent'} · NFC {proofs.nfc_tag_id ? 'lu' : 'absent'} · QR {proofs.qr_code ? 'lu' : 'absent'}</p>
          <button className="btn secondary" onClick={async () => {
            try {
              const gps = await readGps();
              setProofs((prev) => ({ ...prev, ...gps }));
              setMessage('Position locale lue. En attente de confirmation serveur.');
            } catch (err) { setError(err.message); }
          }}>Lire GPS natif</button>
          <button className="btn secondary" onClick={async () => {
            try {
              const nfc = await readNfc();
              setProofs((prev) => ({ ...prev, nfc_tag_id: nfc.nfc_tag_id, nfc_source: 'native' }));
              setMessage('Lecture NFC native déclarée. Un tag statique n’est pas infalsifiable.');
            } catch (err) { setError(err.message); }
          }}>Lire NFC natif</button>
          <button className="btn secondary" onClick={async () => {
            try {
              const qr = await scanQr();
              setProofs((prev) => ({ ...prev, qr_code: qr.qr_code }));
            } catch (err) { setError(err.message); }
          }}>Scanner QR</button>
          <button className="btn secondary" onClick={async () => {
            try {
              await takePhoto();
              setMessage('Photo capturée localement. Authenticité de la scène non garantie.');
            } catch (err) { setError(err.message); }
          }}>Prendre une photo</button>
          {!service && (
            <button className="btn" onClick={async () => {
              setError('');
              try {
                const siteId = boot?.agent?.site_ids?.[0] || boot?.planning?.[0]?.site_id;
                if (!siteId) throw new Error('Aucun site autorisé pour cette prise.');
                const challenge = await api(apiUrl, '/api/clocking/challenge', { method: 'POST', body: { site_id: siteId } });
                const result = await api(apiUrl, '/api/clocking/start', {
                  method: 'POST',
                  body: { site_id: siteId, idempotency_key: crypto.randomUUID(), challenge_id: challenge.challenge_id, nonce: challenge.nonce, ...proofs },
                });
                setMessage(result.confirmed === true ? 'Prise confirmée par le serveur.' : 'Demande enregistrée, non confirmée.');
                await refresh();
              } catch (err) { setError(err.message); }
            }}>Prise de service</button>
          )}
          {service?.status === 'open' && (
            <>
              <button className="btn secondary" onClick={async () => { await api(apiUrl, `/api/clocking/${service.id}/pause/start`, { method: 'POST', body: { idempotency_key: crypto.randomUUID() } }); await refresh(); }}>Pause</button>
              <button className="btn secondary" onClick={async () => { await api(apiUrl, `/api/clocking/${service.id}/extend`, { method: 'POST', body: { reason: 'Prolongation agent', planned_end_at: new Date(Date.now() + 3600_000).toISOString(), idempotency_key: crypto.randomUUID() } }); await refresh(); }}>Prolongation</button>
              <button className="btn danger" onClick={async () => { await api(apiUrl, `/api/clocking/${service.id}/end`, { method: 'POST', body: { idempotency_key: crypto.randomUUID(), ...proofs } }); await refresh(); }}>Fin de service</button>
            </>
          )}
          {service?.status === 'paused' && (
            <button className="btn" onClick={async () => { await api(apiUrl, `/api/clocking/${service.id}/pause/end`, { method: 'POST', body: { idempotency_key: crypto.randomUUID() } }); await refresh(); }}>Reprise</button>
          )}
          {message && <p className="ok">{message}</p>}
          {error && <p className="error">{error}</p>}
        </div>
      )}

      {tab === 'rounds' && (
        <div className="card">
          <h1>Rondes</h1>
          <h2>Prévues et disponibles</h2>
          {(boot?.schedules || []).map((schedule) => (
            <p key={schedule.id}>{schedule.status} · {schedule.templateId || schedule.template_id}</p>
          ))}
          {(boot?.templates || []).map((template) => (
            <div key={template.id}>
              <p>{template.name}</p>
              <button className="btn secondary" onClick={async () => {
                try {
                  const result = await api(apiUrl, '/api/rounds/runs/start', {
                    method: 'POST',
                    body: { template_id: template.id, idempotency_key: crypto.randomUUID() },
                  });
                  setMessage(result.id ? 'Ronde transmise. Confirmation serveur reçue.' : 'Ronde transmise.');
                  await refresh();
                } catch (err) { setError(err.message); }
              }}>Démarrer</button>
            </div>
          ))}
          <h2>En cours et historique</h2>
          {(boot?.rounds || []).length === 0 && <p>Aucune ronde serveur.</p>}
          {(boot?.rounds || []).map((run) => (
            <div key={run.id} className="card">
              <div className="row"><strong>{run.status}</strong><Status>{run.complete ? 'complète' : 'non complète'}</Status></div>
              <p>Restants : {run.remaining ?? '—'}</p>
              {run.status === 'en_cours' && (
                <button className="btn secondary" onClick={async () => {
                  try {
                    await api(apiUrl, `/api/rounds/runs/${run.id}/finish`, { method: 'POST', body: { idempotency_key: crypto.randomUUID() } });
                    await refresh();
                  } catch (err) { setError(err.message); }
                }}>Terminer la ronde</button>
              )}
              {run.status === 'en_cours' && (
                <button className="btn" onClick={async () => {
                  try {
                    const nfc = await readNfc();
                    const checkpoint = (run.rules?.checkpoints || []).find((item) => !(run.scans || []).some((scan) => scan.checkpointId === item.id));
                    const result = await api(apiUrl, `/api/rounds/runs/${run.id}/scan`, {
                      method: 'POST',
                      body: { checkpoint_id: checkpoint?.id, nfc_tag_id: nfc.nfc_tag_id, nfc_source: 'native', idempotency_key: crypto.randomUUID() },
                    });
                    setMessage(result.status ? 'Scan transmis. Confirmation serveur reçue.' : 'Scan transmis.');
                    await refresh();
                  } catch (err) { setError(err.message); }
                }}>Valider le prochain pointeau</button>
              )}
            </div>
          ))}
          {error && <p className="error">{error}</p>}
        </div>
      )}

      {tab === 'logbook' && (
        <Logbook apiUrl={apiUrl} events={boot?.events || []} categories={boot?.categories || []} siteId={boot?.service?.site_id || boot?.agent?.site_ids?.[0]} onDone={refresh} />
      )}

      {tab === 'pti' && (
        <div className="card">
          <h1>Protection PTI</h1>
          <p>MODE TEST. Ce n’est pas un dispositif validé. Une file locale ne protège pas sans réseau.</p>
          <p>État : {protection?.status || 'inconnu'}</p>
          {protection?.protection_active_displayed ? <p>Protection active selon le serveur.</p> : <p>Protection non confirmée. Aucun état rassurant.</p>}
          <p>SOS : {sosState}</p>
          <button className="btn" onClick={async () => {
            setError('');
            try {
              const started = await api(apiUrl, '/api/mobile/pti/protection/start', { method: 'POST', body: { test_mode: true, communication_state: 'en_ligne' } });
              setProtection(started);
            } catch (err) {
              setError(err.message);
            }
          }}>Demander la protection</button>
          <button className="btn danger" onClick={async () => {
            setError('');
            const clientEventId = crypto.randomUUID();
            const payload = {
              type: 'sos',
              client_event_id: clientEventId,
              captured_at: new Date().toISOString(),
              connection_state: navigator.onLine ? 'en_ligne' : 'hors_ligne',
            };
            enqueueCritical({ id: clientEventId, payload, captured_at: payload.captured_at });
            setSosState('enregistré localement — pas encore reçu');
            try {
              if (navigator.vibrate) navigator.vibrate(200);
              const receipt = await api(apiUrl, '/api/mobile/pti/sos', { method: 'POST', body: payload });
              if (receipt?.server_receipt || receipt?.transmission_status === 'received') {
                markCritical(clientEventId, 'recue_serveur', { received_by_server: true, server_id: receipt.id });
                setSosState('alerte reçue par le serveur');
              } else {
                setSosState('transmission non confirmée');
              }
            } catch (err) {
              markCritical(clientEventId, 'en_attente', { last_error: err.message });
              setSosState('impossible de transmettre — file critique conservée');
              setError(err.message);
            }
          }}>SOS</button>
          <p>File critique : {pendingCritical().length} en attente. {listCriticalQueue().length} au total.</p>
          <button className="btn secondary" onClick={async () => {
            for (const item of pendingCritical()) {
              try {
                const receipt = await api(apiUrl, '/api/mobile/pti/sos', { method: 'POST', body: item.payload });
                if (receipt?.server_receipt || receipt?.transmission_status === 'received') {
                  markCritical(item.id, 'recue_serveur', { received_by_server: true });
                }
              } catch {
                markCritical(item.id, 'en_attente');
              }
            }
            setSosState(pendingCritical().length ? 'toujours non confirmé' : 'file critique synchronisée');
          }}>Réessayer la file critique</button>
        </div>
      )}

      {tab === 'more' && (
        <>
          <div className="card">
            <h1>Plus</h1>
            <select value={more} onChange={(e) => setMore(e.target.value)}>
              <option value="planning">Mon planning</option>
              <option value="instructions">Consignes</option>
              <option value="incidents">Incidents</option>
              <option value="notifications">Notifications</option>
              <option value="profile">Mon profil</option>
              <option value="pti">Préparation PTI</option>
              <option value="ops">Exploitation</option>
              <option value="hr">Planning et heures</option>
            </select>
          </div>
          {more === 'planning' && (
            <div className="card">
              <h2>Planning</h2>
              {(boot?.planning || []).map((mission) => <p key={mission.id}>{mission.title || mission.site_id} · {mission.date} {mission.start_time}</p>)}
            </div>
          )}
          {more === 'instructions' && (
            <div className="card">
              <h2>Consignes</h2>
              {(boot?.instructions || []).map((instruction) => (
                <div key={instruction.id}>
                  <p>{instruction.kind} · {instruction.urgent ? 'urgente' : 'standard'} · v{instruction.currentVersion} · {instruction.ackRequired ? 'accusé requis' : 'consultation'}</p>
                  <button className="btn secondary" onClick={async () => {
                    await api(apiUrl, `/api/logbook/instructions/${instruction.id}/ack`, { method: 'POST', body: {} });
                    setMessage('Accusé enregistré côté serveur.');
                    await refresh();
                  }}>Accuser lecture</button>
                </div>
              ))}
            </div>
          )}
          {more === 'incidents' && (
            <div className="card">
              <h2>Incidents</h2>
              <p>La déclaration passe par la main courante puis le dossier incident serveur.</p>
              {(boot?.incidents || []).map((incident) => (
                <p key={incident.id}>{incident.reference} · {incident.status} · {incident.severity}</p>
              ))}
              {(boot?.events || [])[0] && (
                <button className="btn" onClick={async () => {
                  try {
                    await api(apiUrl, '/api/logbook/incidents', {
                      method: 'POST',
                      body: { event_id: boot.events[0].id, description: boot.events[0].description },
                    });
                    setMessage('Incident transmis. Confirmation serveur reçue.');
                    await refresh();
                  } catch (err) { setError(err.message); }
                }}>Déclarer un incident depuis le dernier événement</button>
              )}
            </div>
          )}
          {more === 'notifications' && (
            <div className="card">
              <h2>Notifications</h2>
              <p>Aucune donnée sensible sur l’écran verrouillé. Envoi réel bloqué sans certificats de test.</p>
              <button className="btn" onClick={async () => {
                const push = await registerPush();
                setMessage(push.registered ? 'Enregistrement local demandé. Livraison réelle non disponible ici.' : 'Permission refusée.');
              }}>Préparer les notifications</button>
            </div>
          )}
          {more === 'profile' && (
            <div className="card">
              <h2>Profil</h2>
              <p>{boot?.user?.email}</p>
              <p>Société {boot?.user?.company_id}</p>
              <button className="btn danger" onClick={logout}>Déconnexion</button>
            </div>
          )}
          {more === 'hr' && (
            <div className="card">
              <h2>Planning et heures</h2>
              <p>Consultation du planning publié, confirmation de vacation, congé et heures. Les informations RH des autres agents restent masquées. SOS inchangé.</p>
              <button className="btn" onClick={async () => {
                try {
                  const data = await api(apiUrl, '/api/mobile/hr');
                  setMessage(`Vacations ${data.vacations?.length || 0} · heures ${data.timesheets?.length || 0} · qualifications ${data.trainings?.length || 0}`);
                } catch (err) { setError(err.message); }
              }}>Consulter mon planning RH</button>
              <button className="btn secondary" onClick={async () => {
                try {
                  await api(apiUrl, '/api/mobile/hr/leaves', { method: 'POST', body: { starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 86400000).toISOString(), kind: 'conge' } });
                  setMessage('Demande de congé enregistrée côté serveur.');
                } catch (err) { setError(err.message); }
              }}>Demander un congé</button>
            </div>
          )}
          {more === 'ops' && (
            <div className="card">
              <h2>Exploitation terrain</h2>
              <p>Une clé ou un badge n’est attribué qu’après confirmation serveur. Hors connexion : enregistrement local, attente, confirmation, refus ou conflit.</p>
              <button className="btn" onClick={async () => {
                try {
                  const data = await api(apiUrl, '/api/mobile/ops');
                  setMessage(`Clés ${data.keys?.length || 0} · tâches ${data.tasks?.length || 0} · messages ${data.messages?.length || 0}`);
                } catch (err) { setError(err.message); }
              }}>Consulter l’exploitation autorisée</button>
              <p>Essais physiques NON TESTÉS.</p>
            </div>
          )}
          {more === 'pti' && (
            <div className="card">
              <h2>Préparation technique PTI</h2>
              <p>Étude de capteurs uniquement. Aucune chaîne de secours. Pas un PTI opérationnel.</p>
              <button className="btn secondary" onClick={async () => {
                await watchMotion(() => null);
                setMessage('Capteur de mouvement observé localement. Essai physique NON TESTÉ.');
              }}>Observer le mouvement</button>
              <p>{trackingLimitations().forcedStop}</p>
            </div>
          )}
        </>
      )}

      <nav className="nav">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>
    </div>
  );
}

function Logbook({ apiUrl, events, categories, siteId, onDone }) {
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('manuel');
  const [severity, setSeverity] = useState('info');
  const [error, setError] = useState('');
  return (
    <div className="card">
      <h1>Main courante</h1>
      <select value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="manuel">manuel</option>
        {categories.map((item) => <option key={item.id} value={item.code || item.label}>{item.label}</option>)}
      </select>
      <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
        <option value="info">info</option>
        <option value="attention">attention</option>
        <option value="critique">critique</option>
      </select>
      <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" />
      <button className="btn" onClick={async () => {
        const payload = { description, category, severity, site_id: siteId, client_event_id: crypto.randomUUID(), occurred_at: new Date().toISOString() };
        try {
          await api(apiUrl, '/api/logbook/events', { method: 'POST', body: payload });
          setDescription('');
          await onDone();
        } catch {
          enqueue({ kind: 'logbook', payload });
          setError('Enregistré localement. Pas encore confirmé par le serveur.');
        }
      }}>Déclarer</button>
      {error && <p className="error">{error}</p>}
      {events.map((event) => (
        <div key={event.id}>
          <p>{event.origin} · {event.category} · {event.severity} · {event.description}</p>
          {(event.corrections || []).map((correction) => (
            <p key={correction.id}>Correction : {correction.reason || correction.description || correction.id}</p>
          ))}
        </div>
      ))}
    </div>
  );
}
