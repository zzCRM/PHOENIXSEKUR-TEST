const memory = new Map();

async function nativeStore() {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return null;
    const { SecureStoragePlugin } = await import('capacitor-secure-storage-plugin');
    return SecureStoragePlugin;
  } catch {
    return null;
  }
}

export async function setSecure(key, value) {
  const store = await nativeStore();
  if (store) {
    await store.set({ key, value: String(value) });
    return;
  }
  memory.set(key, String(value));
}

export async function getSecure(key) {
  const store = await nativeStore();
  if (store) {
    try {
      const result = await store.get({ key });
      return result?.value || null;
    } catch {
      return null;
    }
  }
  return memory.get(key) || null;
}

export async function removeSecure(key) {
  const store = await nativeStore();
  if (store) {
    await store.remove({ key }).catch(() => null);
    return;
  }
  memory.delete(key);
}

export function assertNoPlaintextToken(storage = globalThis.localStorage) {
  if (!storage) return true;
  const leaked = storage.getItem('phoenix_access_token') || storage.getItem('phoenix_mobile_token');
  return !leaked;
}
