import React from 'react';
import {ArrowLeft, CloudOff, RefreshCw, Settings} from 'lucide-react';

export interface ModuleTab {
  id: string;
  label: string;
  icon: React.ReactNode;
}

interface ModuleShellProps {
  appTitle: string;
  moduleName: 'Boarding House' | 'Wi-Fi' | 'Piso Net';
  tabs: ModuleTab[];
  activeTab: string;
  onChangeTab: (tabId: string) => void;
  onBack: () => void;
  onOpenSettings: () => void;
  isOnline: boolean;
  pendingOfflineCount: number;
  onOpenOfflineQueue: () => void;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

export const ModuleShell: React.FC<ModuleShellProps> = ({
  appTitle,
  moduleName,
  tabs,
  activeTab,
  onChangeTab,
  onBack,
  onOpenSettings,
  isOnline,
  pendingOfflineCount,
  onOpenOfflineQueue,
  headerRight,
  children,
}) => {
  return (
    <div className="min-h-screen bg-[#F7F3EC] text-[#2E2620] flex flex-col">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 bg-[#FFFDF9]/95 backdrop-blur-md border-b border-[#E2D9CB]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to businesses"
              className="min-h-[44px] px-3 sm:px-3.5 rounded-xl border border-[#D9CEBE] bg-[#F7F3EC] hover:bg-[#EFE8DC] text-[#2E2620] inline-flex items-center gap-1.5 font-semibold text-sm transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
              <span>Back</span>
            </button>

            <div className="min-w-0">
              <p className="text-xs font-medium text-[#6B5E52] truncate leading-tight">
                {appTitle}
              </p>
              <h1 className="text-lg sm:text-xl font-bold text-[#2E2620] truncate leading-tight">
                {moduleName}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerRight}
            {(!isOnline || pendingOfflineCount > 0) && (
              <button
                type="button"
                onClick={onOpenOfflineQueue}
                aria-label="Offline sync queue"
                className="min-h-[44px] px-3 rounded-xl border border-[#DFD4C3] bg-[#FBF3E4] text-xs sm:text-sm font-medium text-[#9A5B13] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {isOnline ? (
                  <RefreshCw className="w-4 h-4" />
                ) : (
                  <CloudOff className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {pendingOfflineCount > 0 ? `${pendingOfflineCount} Pending` : 'Offline'}
                </span>
                {pendingOfflineCount > 0 && (
                  <span className="sm:hidden tabular-nums">{pendingOfflineCount}</span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Settings"
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl border border-[#D9CEBE] bg-[#FFFDF9] hover:bg-[#EFE8DC] text-[#6B5E52] hover:text-[#2E2620] flex items-center justify-center transition-colors shrink-0"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Desktop / Tablet Top Sub-navigation */}
        <nav
          aria-label={`${moduleName} sections`}
          className="hidden md:flex max-w-6xl mx-auto px-6 gap-1 border-t border-[#EFE8DC] overflow-x-auto"
        >
          {tabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`min-h-[44px] px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#4D6B53] text-[#3B5540]'
                    : 'border-transparent text-[#6B5E52] hover:text-[#2E2620]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-10">
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label={`${moduleName} mobile navigation`}
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#FFFDF9]/95 backdrop-blur-md border-t border-[#E2D9CB] pb-safe"
      >
        <div
          className="grid items-center h-16"
          style={{gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`}}
        >
          {tabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`h-full flex flex-col items-center justify-center gap-1 px-1 transition-colors ${
                  active ? 'text-[#3B5540]' : 'text-[#6B5E52]'
                }`}
              >
                <span className={active ? 'text-[#4D6B53]' : 'text-[#6B5E52]'}>
                  {tab.icon}
                </span>
                <span
                  className={`text-[11px] leading-none truncate max-w-full ${
                    active ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
