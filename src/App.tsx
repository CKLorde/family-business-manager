import {useCallback, useEffect, useState} from 'react';
import type {AppSettings, BusinessModule, OfflineTransaction} from './types/business';
import {
  apiRequest,
  captureFamilyKeyFromUrl,
  triggerOfflineSync,
} from './lib/api';
import {
  clearSyncedTransactions,
  listOfflineTransactions,
  removeOfflineTransaction,
} from './lib/offlineSync';
import {useOnlineStatus} from './hooks/usePWAInstall';
import {useLiveSync} from './hooks/useLiveSync';
import {LandingPage} from './components/LandingPage';
import {BoardingHouseModule} from './components/boardingHouse/BoardingHouseModule';
import {WifiModule} from './components/wifi/WifiModule';
import {PisoNetModule} from './components/pisonet/PisoNetModule';
import {SettingsModal} from './components/SettingsModal';
import {OfflineQueueDrawer} from './components/ui/OfflineQueueDrawer';

const SETTINGS_CACHE_KEY = 'fbm_cached_settings';

export default function App() {
  const isOnline = useOnlineStatus();
  const [activeModule, setActiveModule] = useState<BusinessModule | null>(null);
  const [settings, setSettings] = useState<AppSettings>(() => {
    try {
      const cached = localStorage.getItem(SETTINGS_CACHE_KEY);
      if (cached) return JSON.parse(cached);
    } catch {
      // ignore
    }
    return {
      app_title: 'Family Business Manager',
      payment_methods: ['Cash', 'GCash'],
    };
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [offlineDrawerOpen, setOfflineDrawerOpen] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<OfflineTransaction[]>([]);
  const [syncing, setSyncing] = useState(false);

  const refreshOfflineQueue = useCallback(async () => {
    const items = await listOfflineTransactions();
    setOfflineQueue(items);
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const data = await apiRequest<AppSettings>('/api/settings');
      setSettings(data);
      try {
        localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(data));
      } catch {
        // ignore
      }
    } catch {
      // keep cached preference if offline
    }
  }, []);

  useEffect(() => {
    captureFamilyKeyFromUrl();
    loadSettings();
    refreshOfflineQueue();
  }, [loadSettings, refreshOfflineQueue]);

  useLiveSync('settings', loadSettings);

  useEffect(() => {
    document.title = settings.app_title;
  }, [settings.app_title]);

  const handleSyncNow = useCallback(async () => {
    if (!isOnline || syncing) return;
    setSyncing(true);
    try {
      const res = await triggerOfflineSync();
      await refreshOfflineQueue();
      if (res.synced > 0) {
        window.dispatchEvent(new CustomEvent('fbm-sync-completed'));
      }
    } finally {
      setSyncing(false);
    }
  }, [isOnline, syncing, refreshOfflineQueue]);

  useEffect(() => {
    if (isOnline) {
      handleSyncNow();
    }
  }, [isOnline, handleSyncNow]);

  useEffect(() => {
    const onQueueChanged = () => {
      refreshOfflineQueue();
    };
    window.addEventListener('fbm-offline-queue-changed', onQueueChanged);
    const id = window.setInterval(refreshOfflineQueue, 3000);
    return () => {
      window.removeEventListener('fbm-offline-queue-changed', onQueueChanged);
      window.clearInterval(id);
    };
  }, [refreshOfflineQueue]);

  const handleSaveSettings = async (updated: Partial<AppSettings>) => {
    const saved = await apiRequest<AppSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(updated),
    });
    setSettings(saved);
    try {
      localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(saved));
    } catch {
      // ignore
    }
  };

  const pendingCount = offlineQueue.filter(
    (item) => item.status === 'Pending Sync' || item.status === 'Sync Failed' || item.status === 'Syncing'
  ).length;

  return (
    <>
      {activeModule === null && (
        <LandingPage
          appTitle={settings.app_title}
          onSelectModule={setActiveModule}
          onOpenSettings={() => setSettingsOpen(true)}
          isOnline={isOnline}
          pendingOfflineCount={pendingCount}
          onOpenOfflineQueue={() => {
            refreshOfflineQueue();
            setOfflineDrawerOpen(true);
          }}
        />
      )}

      {activeModule === 'boarding_house' && (
        <BoardingHouseModule
          settings={settings}
          onBack={() => setActiveModule(null)}
          onOpenSettings={() => setSettingsOpen(true)}
          isOnline={isOnline}
          pendingOfflineCount={pendingCount}
          onOpenOfflineQueue={() => {
            refreshOfflineQueue();
            setOfflineDrawerOpen(true);
          }}
        />
      )}

      {activeModule === 'wifi' && (
        <WifiModule
          settings={settings}
          onBack={() => setActiveModule(null)}
          onOpenSettings={() => setSettingsOpen(true)}
          isOnline={isOnline}
          pendingOfflineCount={pendingCount}
          onOpenOfflineQueue={() => {
            refreshOfflineQueue();
            setOfflineDrawerOpen(true);
          }}
        />
      )}

      {activeModule === 'pisonet' && (
        <PisoNetModule
          settings={settings}
          onBack={() => setActiveModule(null)}
          onOpenSettings={() => setSettingsOpen(true)}
          isOnline={isOnline}
          pendingOfflineCount={pendingCount}
          onOpenOfflineQueue={() => {
            refreshOfflineQueue();
            setOfflineDrawerOpen(true);
          }}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onSave={handleSaveSettings}
      />

      <OfflineQueueDrawer
        open={offlineDrawerOpen}
        onClose={() => setOfflineDrawerOpen(false)}
        items={offlineQueue}
        isOnline={isOnline}
        syncing={syncing}
        onSyncNow={handleSyncNow}
        onClearSynced={async () => {
          await clearSyncedTransactions();
          await refreshOfflineQueue();
        }}
        onDeleteItem={async (id) => {
          await removeOfflineTransaction(id);
          await refreshOfflineQueue();
        }}
      />
    </>
  );
}
