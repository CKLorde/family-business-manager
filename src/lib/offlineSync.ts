import type {OfflineSyncStatus, OfflineTransaction, OfflineTxType} from '../types/business';

const DB_NAME = 'fbm_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'offline_queue';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, {keyPath: 'client_tx_id'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
  });
}

export function generateTxId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tx_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function notifyOfflineQueueChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fbm-offline-queue-changed'));
  }
}

export async function enqueueOfflineTransaction(params: {
  type: OfflineTxType;
  label: string;
  amount: number;
  payload: Record<string, unknown>;
  client_tx_id?: string;
}): Promise<OfflineTransaction> {
  const tx: OfflineTransaction = {
    client_tx_id: params.client_tx_id || generateTxId(),
    type: params.type,
    label: params.label,
    amount: params.amount,
    payload: params.payload,
    status: 'Pending Sync',
    created_at: new Date().toISOString(),
  };
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE_NAME, 'readwrite');
    t.objectStore(STORE_NAME).put(tx);
    t.oncomplete = () => {
      notifyOfflineQueueChanged();
      resolve(tx);
    };
    t.onerror = () => reject(t.error || new Error('Failed to queue offline transaction.'));
  });
}

export async function listOfflineTransactions(): Promise<OfflineTransaction[]> {
  try {
    const db = await openOfflineDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE_NAME, 'readonly');
      const req = t.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result as OfflineTransaction[]) || [];
        items.sort((a, b) => b.created_at.localeCompare(a.created_at));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function updateOfflineTransactionStatus(
  clientTxId: string,
  status: OfflineSyncStatus,
  errorMessage?: string
): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE_NAME, 'readwrite');
    const store = t.objectStore(STORE_NAME);
    const getReq = store.get(clientTxId);
    getReq.onsuccess = () => {
      const existing = getReq.result as OfflineTransaction | undefined;
      if (existing) {
        existing.status = status;
        existing.error_message = errorMessage;
        if (status === 'Synced') {
          existing.synced_at = new Date().toISOString();
        }
        store.put(existing);
      }
    };
    t.oncomplete = () => {
      notifyOfflineQueueChanged();
      resolve();
    };
    t.onerror = () => reject(t.error);
  });
}

export async function clearSyncedTransactions(): Promise<void> {
  const items = await listOfflineTransactions();
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE_NAME, 'readwrite');
    const store = t.objectStore(STORE_NAME);
    for (const item of items) {
      if (item.status === 'Synced') {
        store.delete(item.client_tx_id);
      }
    }
    t.oncomplete = () => {
      notifyOfflineQueueChanged();
      resolve();
    };
    t.onerror = () => reject(t.error);
  });
}

export async function removeOfflineTransaction(clientTxId: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE_NAME, 'readwrite');
    t.objectStore(STORE_NAME).delete(clientTxId);
    t.oncomplete = () => {
      notifyOfflineQueueChanged();
      resolve();
    };
    t.onerror = () => reject(t.error);
  });
}

export async function syncPendingTransactions(
  getHeaders: () => Record<string, string>
): Promise<{synced: number; failed: number}> {
  const all = await listOfflineTransactions();
  const pending = all.filter((x) => x.status === 'Pending Sync' || x.status === 'Sync Failed');
  if (pending.length === 0) return {synced: 0, failed: 0};

  for (const item of pending) {
    await updateOfflineTransactionStatus(item.client_tx_id, 'Syncing');
  }

  const apiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const syncUrl = apiBase ? `${apiBase}/api/sync/batch` : '/api/sync/batch';

  try {
    const res = await fetch(syncUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getHeaders(),
      },
      body: JSON.stringify({
        items: pending.map((p) => ({
          client_tx_id: p.client_tx_id,
          type: p.type,
          payload: p.payload,
        })),
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg = errBody.error || `Server returned ${res.status}`;
      for (const item of pending) {
        await updateOfflineTransactionStatus(item.client_tx_id, 'Sync Failed', msg);
      }
      return {synced: 0, failed: pending.length};
    }

    const data = (await res.json()) as {
      results: Array<{client_tx_id: string; status: 'synced' | 'failed'; error?: string}>;
    };

    let synced = 0;
    let failed = 0;
    for (const r of data.results || []) {
      if (r.status === 'synced') {
        await updateOfflineTransactionStatus(r.client_tx_id, 'Synced');
        synced++;
      } else {
        await updateOfflineTransactionStatus(
          r.client_tx_id,
          'Sync Failed',
          r.error || 'Server rejected record'
        );
        failed++;
      }
    }
    return {synced, failed};
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network unavailable';
    for (const item of pending) {
      await updateOfflineTransactionStatus(item.client_tx_id, 'Sync Failed', msg);
    }
    return {synced: 0, failed: pending.length};
  }
}
