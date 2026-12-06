import React from 'react';
import {RefreshCw, Trash2, WifiOff} from 'lucide-react';
import type {OfflineTransaction} from '../../types/business';
import {formatPeso} from '../../lib/businessLogic';
import {Modal} from './Modal';

interface OfflineQueueDrawerProps {
  open: boolean;
  onClose: () => void;
  items: OfflineTransaction[];
  isOnline: boolean;
  syncing: boolean;
  onSyncNow: () => void;
  onClearSynced: () => void;
  onDeleteItem: (clientTxId: string) => void;
}

export const OfflineQueueDrawer: React.FC<OfflineQueueDrawerProps> = ({
  open,
  onClose,
  items,
  isOnline,
  syncing,
  onSyncNow,
  onClearSynced,
  onDeleteItem,
}) => {
  const pendingCount = items.filter(
    (i) => i.status === 'Pending Sync' || i.status === 'Sync Failed'
  ).length;
  const syncedCount = items.filter((i) => i.status === 'Synced').length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Offline Sync Queue"
      subtitle="Records entered offline stay on this phone until synced to the central database."
      maxWidthClass="max-w-lg"
    >
      <div className="rounded-xl bg-[#F4EEE4] border border-[#E2D9CB] p-3.5 text-sm text-[#4A3F36] leading-relaxed">
        {!isOnline ? (
          <div className="flex items-center gap-2 font-medium text-[#9A5B13]">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>You are currently offline. New entries will be queued safely on this device.</span>
          </div>
        ) : (
          <span>
            Internet connection detected. Records saved while offline will not appear on the other
            parent&apos;s phone until synchronized.
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={!isOnline || syncing || pendingCount === 0}
          onClick={onSyncNow}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing...' : `Sync Now (${pendingCount})`}
        </button>
        {syncedCount > 0 && (
          <button
            type="button"
            onClick={onClearSynced}
            className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] text-sm font-medium text-[#6B5E52] hover:bg-[#EFE8DC]"
          >
            Clear Synced ({syncedCount})
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-[#6B5E52] py-6 text-center">
          No offline transactions in the queue.
        </p>
      ) : (
        <div className="divide-y divide-[#E8E0D4] border border-[#E2D9CB] rounded-xl bg-white">
          {items.map((item) => (
            <div key={item.client_tx_id} className="p-3.5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#2E2620]">{item.label}</p>
                <p className="text-xs text-[#6B5E52] mt-0.5 tabular-nums">
                  {formatPeso(item.amount)} · {item.status}
                </p>
                {item.error_message && (
                  <p className="text-xs text-[#A63A3A] mt-1">{item.error_message}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDeleteItem(item.client_tx_id)}
                aria-label={`Remove queued item ${item.label}`}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#6B5E52] hover:text-[#A63A3A] hover:bg-[#FDECEC]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};
