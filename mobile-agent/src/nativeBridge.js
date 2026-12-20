import { Capacitor } from '@capacitor/core';

export function platformInfo() {
  return {
    native: Capacitor.isNativePlatform(),
    platform: Capacitor.getPlatform(),
  };
}

export function assertTestApi(apiUrl) {
  if (!apiUrl) throw new Error('URL de test requise');
  if (/phoenixsekur\.com/i.test(apiUrl)) {
    throw new Error('Les identifiants et URL de production sont interdits.');
  }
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
      resolve({
        nfc_tag_id: tag?.id || tag?.uid || tag?.serialNumber || '',
        nfc_source: 'native',
        tag_type: tag?.type || 'statique_inconnu',
        cryptographic: false,
        status,
        tag,
      });
    });
    NFC.addListener('nfcError', (error) => {
      clearTimeout(timer);
      reject(new Error(error?.message || 'Erreur NFC'));
    });
  });
}

export async function scanQr() {
  const { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } = await import('@capacitor/barcode-scanner');
  const result = await CapacitorBarcodeScanner.scanBarcode({ hint: CapacitorBarcodeScannerTypeHint.QR_CODE });
  return { qr_code: result?.ScanResult || result?.content || '', raw: result };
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
  if (permission.location === 'denied') throw new Error('Permission GPS refusée');
  const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
  return {
    permission,
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy_m: position.coords.accuracy,
    captured_at: new Date(position.timestamp || Date.now()).toISOString(),
    mocked: position.mocked === true || position.coords?.mocked === true,
  };
}

let backgroundGeolocationPlugin;

async function backgroundGeolocation() {
  if (!backgroundGeolocationPlugin) {
    const { registerPlugin } = await import('@capacitor/core');
    backgroundGeolocationPlugin = registerPlugin('BackgroundGeolocation');
  }
  return backgroundGeolocationPlugin;
}

export async function startBackgroundGps(onPoint) {
  const BackgroundGeolocation = await backgroundGeolocation();
  return BackgroundGeolocation.addWatcher({
    backgroundMessage: 'Suivi Phoenix Sekur actif pendant le service.',
    backgroundTitle: 'Phoenix Sekur',
    requestPermissions: true,
    stale: false,
    distanceFilter: 25,
  }, (location, error) => onPoint(location, error));
}

export async function stopBackgroundGps(watcherId) {
  const BackgroundGeolocation = await backgroundGeolocation();
  if (watcherId) await BackgroundGeolocation.removeWatcher({ id: watcherId });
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
  };
}

export function trackingLimitations() {
  return {
    forcedStop: 'Un arrêt forcé peut tuer le processus. Le suivi n’est alors pas garanti.',
    reboot: 'Après redémarrage, le suivi n’est pas garanti sans relance explicite.',
    os: 'iOS et Android peuvent interrompre le GPS arrière-plan selon les autorisations et la batterie.',
  };
}
