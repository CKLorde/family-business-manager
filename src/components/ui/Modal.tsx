import React, {useEffect} from 'react';
import {X} from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#2E2620]/45 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div
        className="fixed inset-0"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        className={`relative z-10 w-full ${maxWidthClass} max-h-[92vh] flex flex-col bg-[#FFFDF9] border border-[#E2D9CB] rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden`}
      >
        <div className="sm:hidden w-10 h-1.5 bg-[#D4C9B8] rounded-full mx-auto mt-3" />
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#E8E0D4]">
          <div className="min-w-0">
            <h2 id="modal-title" className="text-lg font-bold text-[#2E2620] leading-snug">
              {title}
            </h2>
            {subtitle && (
              <p className="text-sm text-[#6B5E52] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC] hover:text-[#2E2620] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto space-y-4">{children}</div>
      </div>
    </div>
  );
};
