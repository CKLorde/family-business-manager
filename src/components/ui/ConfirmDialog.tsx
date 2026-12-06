import React from 'react';
import {AlertTriangle} from 'lucide-react';
import {Modal} from './Modal';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
}) => {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidthClass="max-w-md">
      <div className="flex items-start gap-3">
        <div
          className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center ${
            destructive ? 'bg-[#FDECEC] text-[#A63A3A]' : 'bg-[#FBF3E4] text-[#9A5B13]'
          }`}
        >
          <AlertTriangle className="w-5 h-5" />
        </div>
        <p className="text-base text-[#4A3F36] leading-relaxed">{message}</p>
      </div>

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          className="min-h-[44px] px-5 py-2.5 rounded-xl border border-[#D9CEBE] text-base font-medium text-[#2E2620] hover:bg-[#EFE8DC] transition-colors"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={`min-h-[44px] px-5 py-2.5 rounded-xl text-base font-semibold text-white transition-colors ${
            destructive
              ? 'bg-[#A63A3A] hover:bg-[#8C2F2F]'
              : 'bg-[#4D6B53] hover:bg-[#3B5540]'
          } disabled:opacity-60`}
        >
          {loading ? 'Please wait...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
};
