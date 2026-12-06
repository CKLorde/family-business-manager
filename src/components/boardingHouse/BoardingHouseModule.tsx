import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  BarChart3,
  Building2,
  CreditCard,
  DoorOpen,
  LayoutDashboard,
  Plus,
  Receipt,
  Users,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
  BhBill,
  BhElectricityReading,
  BhExpense,
  BhProperty,
  BhRentCharge,
  BhRentPayment,
  BhRoom,
  BhTenant,
  BhWaterBill,
} from '../../types/business';
import {apiRequest} from '../../lib/api';
import {useLiveSync} from '../../hooks/useLiveSync';
import {
  calculateRentCollectedForMonth,
  formatMonthYear,
  formatPeso,
  getCurrentMonthStr,
} from '../../lib/businessLogic';
import {ModuleShell, type ModuleTab} from '../ModuleShell';
import {PropertyManagerModal} from './PropertyManagerModal';
import {RoomsTab} from './RoomsTab';
import {TenantsTab} from './TenantsTab';
import {UtilitiesTab} from './UtilitiesTab';
import {ExpensesBillsTab} from './ExpensesBillsTab';
import {ReportsView} from './ReportsView';
import {EmptyState} from '../ui/EmptyState';

interface BoardingHouseModuleProps {
  settings: AppSettings;
  onBack: () => void;
  onOpenSettings: () => void;
  isOnline: boolean;
  pendingOfflineCount: number;
  onOpenOfflineQueue: () => void;
}

const BH_TABS: ModuleTab[] = [
  {id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />},
  {id: 'rooms', label: 'Rooms', icon: <DoorOpen className="w-5 h-5" />},
  {id: 'tenants', label: 'Tenants', icon: <Users className="w-5 h-5" />},
  {id: 'utilities', label: 'Utilities', icon: <Zap className="w-5 h-5" />},
  {id: 'expenses', label: 'Expenses', icon: <Receipt className="w-5 h-5" />},
];

export const BoardingHouseModule: React.FC<BoardingHouseModuleProps> = ({
  settings,
  onBack,
  onOpenSettings,
  isOnline,
  pendingOfflineCount,
  onOpenOfflineQueue,
}) => {
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [roomsSubView, setRoomsSubView] = useState<'rooms' | 'rent'>('rooms');
  const [showReports, setShowReports] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState<number | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthStr());
  const [propertyManagerOpen, setPropertyManagerOpen] = useState(false);

  const [properties, setProperties] = useState<BhProperty[]>([]);
  const [rooms, setRooms] = useState<BhRoom[]>([]);
  const [tenants, setTenants] = useState<BhTenant[]>([]);
  const [charges, setCharges] = useState<BhRentCharge[]>([]);
  const [payments, setPayments] = useState<BhRentPayment[]>([]);
  const [electricityReadings, setElectricityReadings] = useState<BhElectricityReading[]>([]);
  const [waterBills, setWaterBills] = useState<BhWaterBill[]>([]);
  const [expenses, setExpenses] = useState<BhExpense[]>([]);
  const [bills, setBills] = useState<BhBill[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [propsRes, roomsRes, tenantsRes, chargesRes, paymentsRes, elecRes, waterRes, expRes, billsRes] =
        await Promise.all([
          apiRequest<BhProperty[]>('/api/bh/properties?includeArchived=1'),
          apiRequest<BhRoom[]>('/api/bh/rooms'),
          apiRequest<BhTenant[]>('/api/bh/tenants'),
          apiRequest<BhRentCharge[]>('/api/bh/rent-charges'),
          apiRequest<BhRentPayment[]>('/api/bh/rent-payments'),
          apiRequest<BhElectricityReading[]>('/api/bh/electricity'),
          apiRequest<BhWaterBill[]>('/api/bh/water'),
          apiRequest<BhExpense[]>('/api/bh/expenses'),
          apiRequest<BhBill[]>('/api/bh/bills'),
        ]);
      setProperties(propsRes);
      setRooms(roomsRes);
      setTenants(tenantsRes);
      setCharges(chargesRes);
      setPayments(paymentsRes);
      setElectricityReadings(elecRes);
      setWaterBills(waterRes);
      setExpenses(expRes);
      setBills(billsRes);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to load boarding house records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const onSynced = () => {
      loadData();
    };
    window.addEventListener('fbm-sync-completed', onSynced);
    return () => window.removeEventListener('fbm-sync-completed', onSynced);
  }, [loadData]);

  useLiveSync('bh', loadData);

  const activeProperties = useMemo(
    () => properties.filter((p) => !p.is_archived),
    [properties]
  );

  const propertyRooms = useMemo(() => {
    return rooms.filter((r) => selectedPropertyId == null || r.property_id === selectedPropertyId);
  }, [rooms, selectedPropertyId]);

  const totalRooms = propertyRooms.length;
  const occupiedRooms = propertyRooms.filter((r) => r.status === 'Occupied').length;
  const vacantRooms = propertyRooms.filter((r) => r.status === 'Vacant').length;

  const rentCollectedThisMonth = useMemo(
    () => calculateRentCollectedForMonth(payments, selectedMonth, selectedPropertyId),
    [payments, selectedMonth, selectedPropertyId]
  );

  const handleTabChange = (tabId: string) => {
    setShowReports(false);
    if (tabId === 'rooms') {
      setRoomsSubView('rooms');
    }
    setActiveTab(tabId);
  };

  return (
    <ModuleShell
      appTitle={settings.app_title}
      moduleName="Boarding House"
      tabs={BH_TABS}
      activeTab={activeTab}
      onChangeTab={handleTabChange}
      onBack={onBack}
      onOpenSettings={onOpenSettings}
      isOnline={isOnline}
      pendingOfflineCount={pendingOfflineCount}
      onOpenOfflineQueue={onOpenOfflineQueue}
    >
      {notice && (
        <div
          role="status"
          className="mb-5 p-3.5 rounded-xl bg-[#FFFDF9] border border-[#4D6B53] text-sm text-[#2E2620] flex items-center justify-between gap-3"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-semibold text-[#4D6B53] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Property Selection Dropdown Bar */}
      <div className="mb-6 bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <label
            htmlFor="bh-property-select"
            className="block text-xs font-semibold text-[#6B5E52] mb-1"
          >
            Selected Property
          </label>
          <select
            id="bh-property-select"
            value={selectedPropertyId ?? ''}
            onChange={(e) => setSelectedPropertyId(e.target.value ? Number(e.target.value) : null)}
            className="w-full sm:max-w-sm min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base font-semibold text-[#2E2620]"
          >
            <option value="">All Properties ({activeProperties.length})</option>
            {activeProperties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setPropertyManagerOpen(true)}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] bg-[#F7F3EC] hover:bg-[#EFE8DC] text-sm font-semibold text-[#2E2620] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Building2 className="w-4 h-4 text-[#4D6B53]" />
          Manage Properties
        </button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-[#6B5E52]">
          Loading boarding house records...
        </div>
      ) : activeTab === 'dashboard' && !showReports ? (
        <div className="space-y-7">
          {activeProperties.length === 0 && (
            <EmptyState
              icon={<Building2 className="w-6 h-6" />}
              title="Add Your First Boarding House"
              description="Start by adding your existing boarding house or properties under construction so you can add rooms, tenants, and records."
              actionLabel="Add Property"
              onAction={() => setPropertyManagerOpen(true)}
            />
          )}

          {/* Quick Actions */}
          <section aria-label="Quick Actions">
            <h2 className="text-sm font-semibold text-[#6B5E52] mb-3">Quick Actions</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <button
                type="button"
                onClick={() => {
                  setRoomsSubView('rooms');
                  setActiveTab('rooms');
                }}
                className="min-h-[54px] px-3 py-3 rounded-2xl bg-[#FFFDF9] hover:bg-[#EFE8DC] border border-[#E2D9CB] text-left flex items-center gap-2.5 transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[#E9F0EA] text-[#3B5540] flex items-center justify-center shrink-0">
                  <DoorOpen className="w-4 h-4" />
                </span>
                <span className="text-sm font-semibold text-[#2E2620] whitespace-nowrap truncate">
                  Rooms
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRoomsSubView('rent');
                  setActiveTab('rooms');
                }}
                className="min-h-[54px] px-3 py-3 rounded-2xl bg-[#FFFDF9] hover:bg-[#EFE8DC] border border-[#E2D9CB] text-left flex items-center gap-2.5 transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[#E9F0EA] text-[#3B5540] flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" />
                </span>
                <span className="text-sm font-semibold text-[#2E2620] whitespace-nowrap truncate">
                  Rent
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('tenants')}
                className="min-h-[54px] px-3 py-3 rounded-2xl bg-[#FFFDF9] hover:bg-[#EFE8DC] border border-[#E2D9CB] text-left flex items-center gap-2.5 transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[#F3ECE2] text-[#6E5338] flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4" />
                </span>
                <span className="text-sm font-semibold text-[#2E2620] whitespace-nowrap truncate">
                  Tenants
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('utilities')}
                className="min-h-[54px] px-3 py-3 rounded-2xl bg-[#FFFDF9] hover:bg-[#EFE8DC] border border-[#E2D9CB] text-left flex items-center gap-2.5 transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[#ECEAE5] text-[#4A433C] flex items-center justify-center shrink-0">
                  <Zap className="w-4 h-4" />
                </span>
                <span className="text-sm font-semibold text-[#2E2620] whitespace-nowrap truncate">
                  Utilities
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowReports(true)}
                className="col-span-2 sm:col-span-1 min-h-[54px] px-3 py-3 rounded-2xl bg-[#FFFDF9] hover:bg-[#EFE8DC] border border-[#E2D9CB] text-left flex items-center gap-2.5 transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[#E9F0EA] text-[#3B5540] flex items-center justify-center shrink-0">
                  <BarChart3 className="w-4 h-4" />
                </span>
                <span className="text-sm font-semibold text-[#2E2620] whitespace-nowrap truncate">
                  Reports
                </span>
              </button>
            </div>
          </section>

          {/* Summary Cards with comfortable vertical spacing */}
          <section aria-label="Property Summary" className="pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-[#6B5E52]">
                Summary for {formatMonthYear(selectedMonth)}
              </h2>
              <input
                type="month"
                aria-label="Summary month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="min-h-[40px] px-3 py-1 rounded-xl border border-[#D4C9B8] bg-white text-sm"
              />
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
              <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5">
                <p className="text-sm font-medium text-[#6B5E52]">Total Rooms</p>
                <p className="text-2xl sm:text-3xl font-bold text-[#2E2620] tabular-nums mt-1.5 sm:mt-2">
                  {totalRooms}
                </p>
              </div>
              <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5">
                <p className="text-sm font-medium text-[#6B5E52]">Occupied Rooms</p>
                <p className="text-2xl sm:text-3xl font-bold text-[#2E6F40] tabular-nums mt-1.5 sm:mt-2">
                  {occupiedRooms}
                </p>
              </div>
              <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5">
                <p className="text-sm font-medium text-[#6B5E52]">Vacant Rooms</p>
                <p className="text-2xl sm:text-3xl font-bold text-[#6E5338] tabular-nums mt-1.5 sm:mt-2">
                  {vacantRooms}
                </p>
              </div>
              <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5">
                <p className="text-sm font-medium text-[#6B5E52]">Rent Collected This Month</p>
                <p className="text-xl sm:text-3xl font-bold text-[#2E6F40] tabular-nums mt-1.5 sm:mt-2">
                  {formatPeso(rentCollectedThisMonth)}
                </p>
              </div>
            </div>
          </section>
        </div>
      ) : activeTab === 'dashboard' && showReports ? (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setShowReports(false)}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] bg-[#FFFDF9] hover:bg-[#EFE8DC] text-sm font-semibold"
          >
            ← Back to Dashboard Summary
          </button>
          <ReportsView
            properties={activeProperties}
            selectedPropertyId={selectedPropertyId}
            onSelectProperty={setSelectedPropertyId}
            selectedMonth={selectedMonth}
            onChangeMonth={setSelectedMonth}
            charges={charges}
            payments={payments}
            electricityReadings={electricityReadings}
            waterBills={waterBills}
            expenses={expenses}
            bills={bills}
          />
        </div>
      ) : activeTab === 'rooms' ? (
        <RoomsTab
          properties={activeProperties}
          selectedPropertyId={selectedPropertyId}
          rooms={rooms}
          tenants={tenants}
          charges={charges}
          payments={payments}
          selectedMonth={selectedMonth}
          onChangeMonth={setSelectedMonth}
          paymentMethods={settings.payment_methods}
          subView={roomsSubView}
          onChangeSubView={setRoomsSubView}
          onRefresh={loadData}
          onNotice={setNotice}
        />
      ) : activeTab === 'tenants' ? (
        <TenantsTab
          properties={activeProperties}
          selectedPropertyId={selectedPropertyId}
          rooms={rooms}
          tenants={tenants}
          onRefresh={loadData}
          onNotice={setNotice}
        />
      ) : activeTab === 'utilities' ? (
        <UtilitiesTab
          properties={activeProperties}
          selectedPropertyId={selectedPropertyId}
          rooms={rooms}
          tenants={tenants}
          electricityReadings={electricityReadings}
          waterBills={waterBills}
          onRefresh={loadData}
          onNotice={setNotice}
        />
      ) : (
        <ExpensesBillsTab
          properties={activeProperties}
          selectedPropertyId={selectedPropertyId}
          expenses={expenses}
          bills={bills}
          paymentMethods={settings.payment_methods}
          onRefresh={loadData}
          onNotice={setNotice}
        />
      )}

      <PropertyManagerModal
        open={propertyManagerOpen}
        onClose={() => setPropertyManagerOpen(false)}
        properties={properties}
        onRefresh={loadData}
      />
    </ModuleShell>
  );
};
