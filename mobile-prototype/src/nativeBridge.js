import { Capacitor } from '@capacitor/core';

export function platformInfo() {
  return {
    native: Capacitor.isNativePlatform(),
    platform: Capacitor.getPlatform(),
  };
}

export async function loginTest({ apiUrl, email, password }) {
  if (!apiUrl) throw new Error('URL de test requise');
  if (/phoenixsekur\.com/i.test(apiUrl)) throw new Error('Les identifiants de production sont interdits dans ce prototype.');
  const response = await fetch(`${apiUrl.replace(/\/$/, '')}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, portal: 'entreprise' }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Connexion de test refusée');
  return body;
}

export async function readNfc() {
  const { NFC } = await import('@exxili/capacitor-nfc');
  const status = await NFC.getStatus().catch(() => ({ status: 'UNKNOWN' }));
  if (status.status === 'NOT_SUPPORTED' || status.status === 'DISABLED') {
    throw new Error(`NFC indisponible : ${status.status}`);
  }
  await NFC.startScan({ mode: 'auto' });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Aucun tag NFC lu')), 15000);
    NFC.addListener('nfcTag', (tag) => {
      clearTimeout(timer);
      resolve({ status, tag });
    });
    NFC.addListener('nfcError', (error) => {
      clearTimeout(timer);
      reject(new Error(error?.message || 'Erreur NFC'));
    });
  });
}

export async function scanQr() {
  const { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } = await import('@capacitor/barcode-scanner');
  return CapacitorBarcodeScanner.scanBarcode({ hint: CapacitorBarcodeScannerTypeHint.QR_CODE });
}

export async function takePhoto() {
  const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
  if (Camera.takePhoto) {
    return Camera.takePhoto({ quality: 60, saveToGallery: false });
  }
  return Camera.getPhoto({ resultType: CameraResultType.Uri, source: CameraSource.Camera, quality: 60 });
}

export async function readGps() {
  const { Geolocation } = await import('@capacitor/geolocation');
  const permission = await Geolocation.requestPermissions();
  const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
  return { permission, position };
}

export async function startBackgroundGps(onPoint) {
  const { registerPlugin } = await import('@capacitor/core');
  const BackgroundGeolocation = registerPlugin('BackgroundGeolocation');
  return BackgroundGeolocation.addWatcher({
    backgroundMessage: 'Suivi de test Phoenix Sekur actif.',
    backgroundTitle: 'Prototype Phoenix Sekur',
    requestPermissions: true,
    stale: false,
    distanceFilter: 25,
  }, (location, error) => onPoint(location, error));
}

export async function stopBackgroundGps(watcherId) {
  const { registerPlugin } = await import('@capacitor/core');
  const BackgroundGeolocation = registerPlugin('BackgroundGeolocation');
  if (watcherId) await BackgroundGeolocation.removeWatcher({ id: watcherId });
}

export async function saveSecure(key, value) {
  const { SecureStoragePlugin } = await import('capacitor-secure-storage-plugin');
  await SecureStoragePlugin.set({ key, value });
  return SecureStoragePlugin.get({ key });
}

export async function registerPush() {
  const { PushNotifications } = await import('@capacitor/push-notifications');
  const permission = await PushNotifications.requestPermissions();
  if (permission.receive !== 'granted') return { permission, registered: false };
  await PushNotifications.register();
  return { permission, registered: true, note: 'Jeton APNs/FCM seulement si certificats de test fournis hors production.' };
}

export async function watchMotion(onSample) {
  if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
    const permission = await DeviceMotionEvent.requestPermission();
    if (permission !== 'granted') throw new Error('Permission mouvement refusée');
  }
  const { Motion } = await import('@capacitor/motion');
  return Motion.addListener('accel', onSample);
}

export async function checkRevokedPermissions() {
  const { Geolocation } = await import('@capacitor/geolocation');
  const { Camera } = await import('@capacitor/camera');
  const location = await Geolocation.checkPermissions();
  const camera = await Camera.checkPermissions();
  return {
    location,
    camera,
    revoked: location.location === 'denied' || camera.camera === 'denied',
    note: 'Une permission révoquée doit interrompre la collecte. Aucun essai physique n’a été réalisé ici.',
  };
}

export async function appLifecycleNote() {
  const { App } = await import('@capacitor/app');
  const state = await App.getState();
  return {
    state,
    note: 'Après redémarrage ou arrêt forcé, le suivi GPS n’est pas garanti. iOS et Android peuvent tuer le processus.',
  };
}
