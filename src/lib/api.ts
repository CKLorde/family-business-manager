import {
  enqueueOfflineTransaction,
  generateTxId,
  syncPendingTransactions,
} from './offlineSync';
import type {OfflineTxType} from '../types/business';

const FAMILY_KEY_STORAGE = 'fbm_family_device_key';
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}

export function captureFamilyKeyFromUrl() {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  const key = params.get('key');
  if (key) {
    try {
      localStorage.setItem(FAMILY_KEY_STORAGE, key);
    } catch {
      // ignore storage failure
    }
  }
}

export function getFamilyKeyHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const key = localStorage.getItem(FAMILY_KEY_STORAGE);
    return key ? {'x-family-key': key} : {};
  } catch {
    return {};
  }
}

export function getFamilyKeyQueryParam(): string {
  if (typeof window === 'undefined') return '';
  try {
    const key = localStorage.getItem(FAMILY_KEY_STORAGE);
    return key ? `?key=${encodeURIComponent(key)}` : '';
  } catch {
    return '';
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body ? {'Content-Type': 'application/json'} : {}),
    ...getFamilyKeyHeaders(),
    ...((options.headers as Record<string, string>) || {}),
  };

  const res = await fetch(resolveApiUrl(path), {...options, headers});
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {error: text};
    }
  }

  if (!res.ok) {
    const msg =
      (data as {error?: string})?.error || `Request failed with status ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

/**
 * Posts a queueable transaction (rent payment, Wi-Fi payment, Piso Net collection, or expense).
 * If the device is offline or the network call fails due to connectivity, stores it in IndexedDB
 * with a unique client_tx_id and status "Pending Sync" instead of falsely claiming it saved to the server.
 */
export async function submitWithOfflineSupport<T>(params: {
  endpoint: string;
  offlineType: OfflineTxType;
  label: string;
  amount: number;
  payload: Record<string, unknown>;
}): Promise<{queuedOffline: boolean; data?: T}> {
  const clientTxId = generateTxId();
  const payloadWithId = {...params.payload, client_tx_id: clientTxId};

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await enqueueOfflineTransaction({
      type: params.offlineType,
      label: params.label,
      amount: params.amount,
      payload: payloadWithId,
      client_tx_id: clientTxId,
    });
    return {queuedOffline: true};
  }

  try {
    const data = await apiRequest<T>(params.endpoint, {
      method: 'POST',
      body: JSON.stringify(payloadWithId),
    });
    return {queuedOffline: false, data};
  } catch (err) {
    // Only queue offline if it is genuinely a network/fetch connectivity failure
    if (err instanceof TypeError) {
      await enqueueOfflineTransaction({
        type: params.offlineType,
        label: params.label,
        amount: params.amount,
        payload: payloadWithId,
        client_tx_id: clientTxId,
      });
      return {queuedOffline: true};
    }
    throw err;
  }
}

export async function triggerOfflineSync() {
  return syncPendingTransactions(getFamilyKeyHeaders);
}
