import React, {useEffect, useState} from 'react';
import type {AppSettings} from '../types/business';
import {Modal} from './ui/Modal';
import {PWAInstallButton} from './ui/PWAInstallButton';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onSave: (updated: Partial<AppSettings>) => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onSave,
}) => {
  const [title, setTitle] = useState(settings.app_title);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setTitle(settings.app_title);
      setError('');
    }
  }, [open, settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Title cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({app_title: title.trim()});
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Settings"
      subtitle="Customize your app title."
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="p-3 rounded-xl bg-[#FDECEC] border border-[#F5C6C6] text-sm text-[#A63A3A]">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="settings-app-title"
            className="block text-sm font-semibold text-[#2E2620] mb-1.5"
          >
            Title
          </label>
          <input
            id="settings-app-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Family Business Manager"
            className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-[#D4C9B8] bg-white text-base text-[#2E2620] focus:outline-none focus:ring-2 focus:ring-[#4D6B53]"
          />
          <p className="text-xs text-[#6B5E52] mt-1.5">
            Displayed on the home screen and above each business name.
          </p>
        </div>

        <PWAInstallButton />

        <div className="flex justify-end gap-2 pt-2 border-t border-[#E8E0D4]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-5 py-2.5 rounded-xl border border-[#D4C9B8] text-base font-medium text-[#2E2620] hover:bg-[#EFE8DC]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] px-6 py-2.5 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
