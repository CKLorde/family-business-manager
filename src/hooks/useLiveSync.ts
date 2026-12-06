import {useEffect, useRef} from 'react';
import {apiRequest, getFamilyKeyQueryParam, resolveApiUrl} from '../lib/api';

export type ClientSyncScope = 'settings' | 'bh' | 'wifi' | 'pisonet';

interface SyncEventPayload {
  scope?: string;
  revision?: number;
}

/**
 * Keeps the active view synchronized across multiple family devices in real time
 * via Server-Sent Events (/api/events), plus foreground/focus revision checks.
 */
export function useLiveSync(
  scope: ClientSyncScope,
  onRefresh: () => void | Promise<void>
): void {
  const latestRevisionRef = useRef<number>(0);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let timer: number | null = null;
    let closed = false;

    const scheduleRefresh = () => {
      if (closed) return;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        timer = null;
        if (!closed) {
          refreshRef.current();
        }
      }, 150);
    };

    const checkRevision = async () => {
      if (closed || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      try {
        const res = await apiRequest<{revision: number}>('/api/sync/revision');
        if (typeof res.revision === 'number') {
          if (latestRevisionRef.current === 0) {
            latestRevisionRef.current = res.revision;
          } else if (res.revision > latestRevisionRef.current) {
            latestRevisionRef.current = res.revision;
            scheduleRefresh();
          }
        }
      } catch {
        // ignore transient offline/network errors
      }
    };

    let eventSource: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      const url = resolveApiUrl(`/api/events${getFamilyKeyQueryParam()}`);
      eventSource = new EventSource(url);
      eventSource.addEventListener('sync', (evt: MessageEvent) => {
        try {
          const data = JSON.parse(String(evt.data || '{}')) as SyncEventPayload;
          const rev = Number(data.revision || 0);
          if (data.scope === 'init') {
            if (rev > latestRevisionRef.current) {
              latestRevisionRef.current = rev;
            }
            return;
          }
          if (rev > latestRevisionRef.current) {
            latestRevisionRef.current = rev;
            if (data.scope === scope || data.scope === 'all') {
              scheduleRefresh();
            }
          }
        } catch {
          // ignore malformed keepalive/event payloads
        }
      });
    }

    const onVisibleOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkRevision();
      }
    };

    window.addEventListener('focus', onVisibleOrFocus);
    document.addEventListener('visibilitychange', onVisibleOrFocus);
    const fallbackPollId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        checkRevision();
      }
    }, 20000);

    return () => {
      closed = true;
      if (timer !== null) window.clearTimeout(timer);
      if (eventSource) eventSource.close();
      window.removeEventListener('focus', onVisibleOrFocus);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
      window.clearInterval(fallbackPollId);
    };
  }, [scope]);
}
