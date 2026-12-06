import React from 'react';
import {ArrowRight, CloudOff, Home, Monitor, RefreshCw, Settings, Wifi} from 'lucide-react';
import type {BusinessModule} from '../types/business';
import {PWAInstallButton} from './ui/PWAInstallButton';

interface LandingPageProps {
  appTitle: string;
  onSelectModule: (mod: BusinessModule) => void;
  onOpenSettings: () => void;
  isOnline: boolean;
  pendingOfflineCount: number;
  onOpenOfflineQueue: () => void;
}

const BUSINESS_CARDS: Array<{
  id: BusinessModule;
  label: string;
  description: string;
  icon: React.ReactNode;
  accentBg: string;
  accentText: string;
}> = [
  {
    id: 'boarding_house',
    label: 'Boarding House',
    description: 'Properties, rooms, tenants, rent payments, utilities, bills & expenses',
    icon: <Home className="w-8 h-8" />,
    accentBg: 'bg-[#E9F0EA]',
    accentText: 'text-[#3B5540]',
  },
  {
    id: 'wifi',
    label: 'Wi-Fi',
    description: 'Locations, subscribers, monthly billing & collections',
    icon: <Wifi className="w-8 h-8" />,
    accentBg: 'bg-[#F3ECE2]',
    accentText: 'text-[#6E5338]',
  },
  {
    id: 'pisonet',
    label: 'Piso Net',
    description: 'Branches, computer units, monthly collections & expenses',
    icon: <Monitor className="w-8 h-8" />,
    accentBg: 'bg-[#ECEAE5]',
    accentText: 'text-[#4A433C]',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  appTitle,
  onSelectModule,
  onOpenSettings,
  isOnline,
  pendingOfflineCount,
  onOpenOfflineQueue,
}) => {
  return (
    <div className="min-h-screen bg-[#F7F3EC] text-[#2E2620] flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-5 pt-5 pb-2 flex items-center justify-end gap-2.5">
        {(!isOnline || pendingOfflineCount > 0) && (
          <button
            type="button"
            onClick={onOpenOfflineQueue}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#DFD4C3] bg-[#FFFDF9] hover:bg-[#EFE8DC] text-sm font-medium text-[#6E5338] inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            {isOnline ? (
              <RefreshCw className="w-4 h-4" />
            ) : (
              <CloudOff className="w-4 h-4 text-[#9A5B13]" />
            )}
            <span>
              {pendingOfflineCount > 0
                ? `${pendingOfflineCount} Pending Sync`
                : 'Offline Mode'}
            </span>
          </button>
        )}
        <PWAInstallButton compact />
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Settings"
          className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D9CEBE] bg-[#FFFDF9] hover:bg-[#EFE8DC] text-sm font-semibold text-[#2E2620] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <Settings className="w-4 h-4 text-[#6B5E52]" />
          <span>Settings</span>
        </button>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-5 py-4 sm:py-12 flex flex-col justify-center">
        <div className="max-w-2xl mb-5 sm:mb-10">
          <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[#2E2620] text-balance">
            {appTitle}
          </h1>
          <p className="mt-1.5 sm:mt-2.5 text-base sm:text-lg text-[#6B5E52] leading-relaxed">
            Manage all your family businesses in one place.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-5">
          {BUSINESS_CARDS.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectModule(card.id)}
              className="group text-left bg-[#FFFDF9] hover:bg-[#FAF6EE] border border-[#E2D9CB] hover:border-[#4D6B53] rounded-2xl p-4 sm:p-6 shadow-xs transition-all duration-150 flex flex-col justify-between min-h-[144px] sm:min-h-[188px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4D6B53]"
            >
              <div>
                <div className="flex items-center gap-3.5 sm:block">
                  <div
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl ${card.accentBg} ${card.accentText} flex items-center justify-center sm:mb-5 shrink-0 transition-transform duration-150 group-hover:scale-[1.03]`}
                  >
                    {card.icon}
                  </div>
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold text-[#2E2620]">{card.label}</h2>
                    <p className="mt-0.5 sm:mt-1.5 text-sm text-[#6B5E52] leading-snug sm:leading-relaxed">
                      {card.description}
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-3 sm:mt-5 pt-2.5 sm:pt-3 border-t border-[#EFE8DC] flex items-center justify-between text-sm font-semibold text-[#4D6B53]">
                <span>Open {card.label}</span>
                <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
              </div>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
};
