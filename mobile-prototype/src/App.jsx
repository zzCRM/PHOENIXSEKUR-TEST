import React, { useMemo, useState } from 'react';
import {
  appLifecycleNote,
  checkRevokedPermissions,
  loginTest,
  platformInfo,
  readGps,
  readNfc,
  registerPush,
  saveSecure,
  scanQr,
  startBackgroundGps,
  stopBackgroundGps,
  takePhoto,
  watchMotion,
} from './nativeBridge.js';
import { enqueue, flush, readQueue } from './offlineQueue.js';

export default function App() {
  const info = useMemo(() => platformInfo(), []);
  const [apiUrl, setApiUrl] = useState('http://127.0.0.1:3010');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [log, setLog] = useState('Prototype isolé. Aucun essai physique n’est déclaré réussi sans téléphone.');
  const [watcherId, setWatcherId] = useState(null);
  const [serviceActive, setServiceActive] = useState(false);

  const write = (value) => setLog(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  const run = (label, fn) => async () => {
    try {
      write(`${label}…`);
      write(await fn());
    } catch (error) {
      write(`${label} : ${error.message}`);
    }
  };

  return (
    <main>
      <h1>Phoenix Sekur — prototype Capacitor</h1>
      <p className="muted">Étude de faisabilité isolée. Pas de publication, pas de PTI commercial, pas d’identifiants de production.</p>
      <section>
        <strong>Plateforme</strong>
        <pre>{JSON.stringify(info, null, 2)}</pre>
      </section>
      <section>
        <strong>Authentification de test</strong>
        <div>
          <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} placeholder="URL API de test" />
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-mail de test" />
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mot de passe de test" />
          <button onClick={run('Connexion', () => loginTest({ apiUrl, email, password }))}>Connexion</button>
        </div>
      </section>
      <section>
        <strong>Capteurs et preuves natives</strong>
        <div>
          <button onClick={run('NFC', readNfc)}>NFC natif</button>
          <button onClick={run('QR', scanQr)}>QR caméra</button>
          <button onClick={run('Photo', takePhoto)}>Photo</button>
          <button onClick={run('GPS', readGps)}>GPS natif</button>
          <button onClick={run('Push', registerPush)}>Notifications</button>
          <button onClick={run('Stockage', () => saveSecure('prototype_token', 'test-only'))}>Stockage sécurisé</button>
          <button onClick={run('Permissions', checkRevokedPermissions)}>Permissions révoquées</button>
          <button onClick={run('Cycle de vie', appLifecycleNote)}>Redémarrage / arrêt forcé</button>
        </div>
      </section>
      <section>
        <strong>Service et GPS arrière-plan</strong>
        <div>
          <button onClick={run('Début suivi', async () => {
            const id = await startBackgroundGps((location, error) => write(error || location));
            setWatcherId(id);
            setServiceActive(true);
            return { watcherId: id, serviceActive: true };
          })}>Démarrer le suivi</button>
          <button onClick={run('Fin de service', async () => {
            await stopBackgroundGps(watcherId);
            setWatcherId(null);
            setServiceActive(false);
            return { stopped: true, note: 'Le suivi est arrêté à la fin de service. Un arrêt forcé par l’OS peut aussi l’interrompre.' };
          })}>Arrêter en fin de service</button>
        </div>
        <p className="muted">Service actif : {serviceActive ? 'oui' : 'non'}. Un arrêt forcé de l’application n’est pas présenté comme un suivi garanti.</p>
      </section>
      <section>
        <strong>Mouvement, chute, immobilité</strong>
        <button onClick={run('Mouvement', async () => {
          await watchMotion((sample) => write(sample));
          return 'Écoute des accélérations démarrée. Détection de chute et d’immobilité : faisabilité seulement, NON TESTÉ sur téléphone.';
        })}>Capteurs de mouvement</button>
      </section>
      <section>
        <strong>File hors connexion</strong>
        <button onClick={() => { enqueue({ id: crypto.randomUUID(), kind: 'event', payload: { source: 'prototype' } }); write(readQueue()); }}>Enregistrer localement</button>
        <button onClick={run('Sync', () => flush(async () => {
          throw Object.assign(new Error('Serveur de test injoignable'), { status: 503 });
        }))}>Synchroniser</button>
      </section>
      <section>
        <strong>Journal</strong>
        <pre>{log}</pre>
      </section>
    </main>
  );
}
