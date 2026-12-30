import * as SecureStore from 'expo-secure-store';
import { API_URL } from './config';

const ACCESS = 'uniride.access';
const REFRESH = 'uniride.refresh';

let accessToken = null;
let refreshToken = null;
let onSessionExpired = () => {};

export async function loadTokens() {
  accessToken = await SecureStore.getItemAsync(ACCESS);
  refreshToken = await SecureStore.getItemAsync(REFRESH);
  return !!accessToken;
}

export async function saveTokens(access, refresh) {
  accessToken = access;
  if (refresh) refreshToken = refresh;
  await SecureStore.setItemAsync(ACCESS, access);
  if (refresh) await SecureStore.setItemAsync(REFRESH, refresh);
}

export async function clearTokens() {
  accessToken = null;
  refreshToken = null;
  await SecureStore.deleteItemAsync(ACCESS);
  await SecureStore.deleteItemAsync(REFRESH);
}

export const getAccessToken = () => accessToken;
export const getRefreshToken = () => refreshToken;
export const setSessionExpiredHandler = (fn) => (onSessionExpired = fn);

let refreshing = null;
async function refreshAccess() {
  if (!refreshToken) return false;
  refreshing ||= (async () => {
    try {
      const res = await fetch(`${API_URL}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) return false;
      const data = await res.json();
      await saveTokens(data.accessToken, data.refreshToken);
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

/**
 * api('/api/offers', { method: 'POST', body: {...} })
 * api('/api/drivers/apply', { method: 'POST', form: FormData })
 */
export async function api(path, { method = 'GET', body, form, retry = true, timeoutMs = 20000 } = {}) {
  const headers = { Accept: 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (body) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: form || (body ? JSON.stringify(body) : undefined),
      signal: AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch {
    throw new ApiError(`Cannot reach the UniRide server at ${API_URL}. Check your internet connection.`, 0);
  }

  if (res.status === 401 && retry && !path.startsWith('/api/auth/login')) {
    if (await refreshAccess()) return api(path, { method, body, form, retry: false, timeoutMs });
    await clearTokens();
    onSessionExpired();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data);
  return data;
}

/** Build a FormData file part from an expo-image-picker asset. */
export function fileFromAsset(asset, fallbackName = 'photo.jpg') {
  const name = asset.fileName || fallbackName;
  const type = asset.mimeType || (name.endsWith('.png') ? 'image/png' : 'image/jpeg');
  return { uri: asset.uri, name, type };
}

export const fileUrl = (path) => (path ? (path.startsWith('http') ? path : `${API_URL}${path}`) : null);
