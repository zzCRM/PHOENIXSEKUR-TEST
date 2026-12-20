import { getSecure } from './secureStore.js';
import { assertTestApi } from './nativeBridge.js';

export async function api(apiUrl, path, { method = 'GET', body, token } = {}) {
  assertTestApi(apiUrl);
  const access = token || await getSecure('phoenix_mobile_token');
  const response = await fetch(`${apiUrl.replace(/\/$/, '')}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(access ? { Authorization: `Bearer ${access}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Requête refusée');
    error.status = response.status;
    error.code = data.code;
    error.data = data;
    throw error;
  }
  return data;
}
