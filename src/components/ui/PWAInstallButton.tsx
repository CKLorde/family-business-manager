import React, {useState} from 'react';
import {Download} from 'lucide-react';
import {usePWAInstall} from '../../hooks/usePWAInstall';
import {Modal} from './Modal';

export const PWAInstallButton: React.FC<{compact?: boolean}> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white font-semibold transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'min-h-[44px] px-3.5 py-2 text-sm' : 'min-h-[48px] px-5 py-2.5 text-base w-full'
        }`}
      >
        <Download className="w-4 h-4" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 rounded-xl border border-[#D4C9B8] bg-[#FFFDF9] hover:bg-[#EFE8DC] text-[#2E2620] font-medium transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'min-h-[44px] px-3.5 py-2 text-sm' : 'min-h-[48px] px-5 py-2.5 text-base w-full'
          }`}
        >
          <Download className="w-4 h-4" />
          Install on iPhone / iPad
        </button>

        <Modal
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title="Install on iPhone or iPad"
          maxWidthClass="max-w-sm"
        >
          <ol className="space-y-2 text-base text-[#4A3F36] list-decimal list-inside leading-relaxed">
            <li>
              Tap the <strong>Share</strong> button in your Safari toolbar.
            </li>
            <li>
              Scroll down and tap <strong>Add to Home Screen</strong>.
            </li>
          </ol>
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="w-full min-h-[44px] rounded-xl bg-[#4D6B53] text-white font-semibold"
          >
            Got it
          </button>
        </Modal>
      </>
    );
  }

  return null;
};
