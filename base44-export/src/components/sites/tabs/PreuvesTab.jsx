import React, { useMemo, useState } from 'react';
import { MapContainer, TileLayer, Circle, Polygon, Marker, useMapEvents } from 'react-leaflet';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { clockingApi } from '@/api/clockingClient';
import { toast } from 'sonner';
import 'leaflet/dist/leaflet.css';

const TOGGLES = [
  ['gpsRequired', 'GPS obligatoire'],
  ['geofenceRequired', 'Blocage hors périmètre'],
  ['nfcRequired', 'NFC obligatoire'],
  ['qrRequired', 'QR obligatoire'],
  ['photoRequired', 'Photo obligatoire'],
  ['endGpsRequired', 'GPS obligatoire en fin de service'],
  ['endNfcRequired', 'NFC obligatoire en fin de service'],
  ['endQrRequired', 'QR obligatoire en fin de service'],
  ['endPhotoRequired', 'Photo obligatoire en fin de service'],
  ['gpsTrackingEnabled', 'Suivi GPS pendant le service'],
  ['gpsDuringPause', 'Suivi GPS pendant la pause'],
  ['exitAlertEnabled', 'Alerte de sortie'],
  ['derogationAllowed', 'Dérogation autorisée'],
  ['offlinePendingAllowed', 'Demande provisoire hors connexion'],
];

function ClickCapture({ onAdd }) {
  useMapEvents({
    click(event) {
      onAdd({ lat: event.latlng.lat, lng: event.latlng.lng });
    },
  });
  return null;
}

export default function PreuvesTab({ form, update, siteId }) {
  const policy = form.prise_de_service_policy || {};
  const polygon = form.geofence_polygon || [];
  const [draft, setDraft] = useState({ lat: '', lng: '' });
  const [qrInfo, setQrInfo] = useState(null);
  const hasCenter = Number.isFinite(Number(form.latitude)) && Number.isFinite(Number(form.longitude));
  const center = useMemo(
    () => (hasCenter ? [Number(form.latitude), Number(form.longitude)] : null),
    [form.latitude, form.longitude, hasCenter],
  );

  const setPolicy = (key, value) => update('prise_de_service_policy', { ...policy, [key]: value });
  const addPoint = (point) => update('geofence_polygon', [...polygon, point]);

  const issueQr = async (kind) => {
    if (!siteId) {
      toast.error('Enregistrez le site avant de générer un QR.');
      return;
    }
    try {
      const issued = await clockingApi.issueQr(siteId, { kind, ttl_seconds: 120 });
      setQrInfo(issued);
      toast.success(kind === 'dynamic' ? 'QR dynamique généré' : 'QR fixe généré');
    } catch (err) {
      toast.error(err.message || 'Génération QR impossible');
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h3 className="text-base font-semibold text-slate-700 mb-1">Preuves de présence</h3>
        <p className="text-sm text-muted-foreground">
          Ces règles sont validées par le serveur. Un QR fixe peut être photographié. Une lecture NFC navigateur n’est pas une preuve native.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-card divide-y divide-border">
        {TOGGLES.map(([key, label]) => (
          <div key={key} className="flex items-center justify-between gap-4 p-4">
            <span className="text-sm text-slate-700">{label}</span>
            <Switch checked={policy[key] === true} onCheckedChange={(value) => setPolicy(key, value)} />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Rayon GPS (m)</Label>
          <Input type="number" value={policy.gpsRadiusM ?? form.geofence_radius ?? 200} onChange={(e) => setPolicy('gpsRadiusM', Number(e.target.value))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Incertitude GPS max (m)</Label>
          <Input type="number" value={policy.gpsMaxAccuracyM ?? 50} onChange={(e) => setPolicy('gpsMaxAccuracyM', Number(e.target.value))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Ancienneté max (s)</Label>
          <Input type="number" value={policy.gpsMaxAgeSeconds ?? 60} onChange={(e) => setPolicy('gpsMaxAgeSeconds', Number(e.target.value))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Fréquence de suivi (s)</Label>
          <Input type="number" value={policy.gpsTrackIntervalSeconds ?? 60} onChange={(e) => setPolicy('gpsTrackIntervalSeconds', Number(e.target.value))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">Combinaison</Label>
          <select
            className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={policy.proofLogic || 'AND'}
            onChange={(e) => setPolicy('proofLogic', e.target.value)}
          >
            <option value="AND">Toutes les preuves (AND)</option>
            <option value="OR">Au moins une preuve (OR)</option>
          </select>
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-xs font-medium">Périmètre cartographique</Label>
        {!hasCenter && (
          <p className="text-xs text-muted-foreground">
            Aucune coordonnée n’est inventée. Renseignez d’abord la latitude et la longitude du site.
          </p>
        )}
        {hasCenter && (
          <div className="h-64 rounded-lg overflow-hidden border border-border">
            <MapContainer center={center} zoom={16} style={{ height: '100%', width: '100%' }}>
              <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <Marker position={center} />
              <Circle center={center} radius={Number(policy.gpsRadiusM ?? form.geofence_radius ?? 200)} />
              {polygon.length >= 3 && <Polygon positions={polygon.map((point) => [point.lat, point.lng])} />}
              <ClickCapture onAdd={addPoint} />
            </MapContainer>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Cliquez sur la carte pour ajouter un sommet. Le serveur refuse un polygone invalide.</p>
        <div className="flex gap-2">
          <Input placeholder="Latitude" value={draft.lat} onChange={(e) => setDraft({ ...draft, lat: e.target.value })} />
          <Input placeholder="Longitude" value={draft.lng} onChange={(e) => setDraft({ ...draft, lng: e.target.value })} />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (!draft.lat || !draft.lng) return;
              addPoint({ lat: Number(draft.lat), lng: Number(draft.lng) });
              setDraft({ lat: '', lng: '' });
            }}
          >
            Ajouter
          </Button>
          <Button type="button" variant="outline" onClick={() => update('geofence_polygon', [])}>Effacer</Button>
        </div>
        <ul className="text-xs text-muted-foreground space-y-1">
          {polygon.map((point, index) => (
            <li key={`${point.lat}-${point.lng}-${index}`}>{index + 1}. {point.lat}, {point.lng}</li>
          ))}
        </ul>
      </div>

      <div className="space-y-2">
        <Label className="text-xs font-medium">QR Codes du site</Label>
        <p className="text-xs text-muted-foreground">Un QR fixe peut être photographié. Un QR dynamique peut être relayé pendant sa durée de validité.</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => issueQr('static')}>Générer un QR fixe</Button>
          <Button type="button" variant="outline" onClick={() => issueQr('dynamic')}>Générer un QR dynamique</Button>
          {qrInfo?.id && (
            <Button type="button" variant="outline" onClick={() => clockingApi.revokeQr(qrInfo.id).then(() => toast.success('QR révoqué'))}>
              Révoquer
            </Button>
          )}
        </div>
        {qrInfo?.token && (
          <p className="text-xs break-all bg-muted/40 p-2 rounded">Jeton à usage unique d’affichage : {qrInfo.token}</p>
        )}
      </div>
    </div>
  );
}
