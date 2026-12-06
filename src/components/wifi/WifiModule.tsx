import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Archive,
  CreditCard,
  Edit3,
  LayoutDashboard,
  MapPin,
  Plus,
  RotateCcw,
  Trash2,
  Users,
  Wifi,
} from 'lucide-react';
import type {
  AppSettings,
  SubscriberStatus,
  WifiCharge,
  WifiLocation,
  WifiPayment,
  WifiSubscriber,
} from '../../types/business';
import {apiRequest, submitWithOfflineSupport} from '../../lib/api';
import {useLiveSync} from '../../hooks/useLiveSync';
import {
  formatMonthYear,
  formatPeso,
  formatReadableDate,
  getCurrentDateStr,
  getCurrentMonthStr,
  roundCurrency,
} from '../../lib/businessLogic';
import {ModuleShell, type ModuleTab} from '../ModuleShell';
import {Modal} from '../ui/Modal';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import {EmptyState} from '../ui/EmptyState';

interface WifiModuleProps {
  settings: AppSettings;
  onBack: () => void;
  onOpenSettings: () => void;
  isOnline: boolean;
  pendingOfflineCount: number;
  onOpenOfflineQueue: () => void;
}

const WIFI_TABS: ModuleTab[] = [
  {id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />},
  {id: 'subscribers', label: 'Subscribers', icon: <Users className="w-5 h-5" />},
  {id: 'billing', label: 'Billing', icon: <CreditCard className="w-5 h-5" />},
];

export const WifiModule: React.FC<WifiModuleProps> = ({
  settings,
  onBack,
  onOpenSettings,
  isOnline,
  pendingOfflineCount,
  onOpenOfflineQueue,
}) => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedLocationId, setSelectedLocationId] = useState<number | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthStr());

  const [locations, setLocations] = useState<WifiLocation[]>([]);
  const [subscribers, setSubscribers] = useState<WifiSubscriber[]>([]);
  const [charges, setCharges] = useState<WifiCharge[]>([]);
  const [payments, setPayments] = useState<WifiPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Location manager modal
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [editingLoc, setEditingLoc] = useState<WifiLocation | null>(null);
  const [locName, setLocName] = useState('');
  const [locNotes, setLocNotes] = useState('');
  const [locError, setLocError] = useState('');
  const [deleteLocTarget, setDeleteLocTarget] = useState<WifiLocation | null>(null);

  // Subscriber modal
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<WifiSubscriber | null>(null);
  const [subName, setSubName] = useState('');
  const [subContact, setSubContact] = useState('');
  const [subAddress, setSubAddress] = useState('');
  const [subLocId, setSubLocId] = useState('');
  const [subFee, setSubFee] = useState('');
  const [subInstallDate, setSubInstallDate] = useState(getCurrentDateStr());
  const [subStatus, setSubStatus] = useState<SubscriberStatus>('Active');
  const [subRemarks, setSubRemarks] = useState('');
  const [subError, setSubError] = useState('');
  const [savingSub, setSavingSub] = useState(false);
  const [deleteSubTarget, setDeleteSubTarget] = useState<WifiSubscriber | null>(null);

  // Billing payment modal
  const [payTarget, setPayTarget] = useState<WifiCharge | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getCurrentDateStr());
  const [payMethod, setPayMethod] = useState(settings.payment_methods[0] || 'Cash');
  const [payRemarks, setPayRemarks] = useState('');
  const [payError, setPayError] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  // Single charge modal
  const [singleChargeOpen, setSingleChargeOpen] = useState(false);
  const [chargeSubId, setChargeSubId] = useState('');
  const [chargeAmt, setChargeAmt] = useState('');
  const [chargeDue, setChargeDue] = useState(`${selectedMonth}-05`);
  const [chargeError, setChargeError] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [locs, subs, chgs, pays] = await Promise.all([
        apiRequest<WifiLocation[]>('/api/wifi/locations?includeArchived=1'),
        apiRequest<WifiSubscriber[]>('/api/wifi/subscribers'),
        apiRequest<WifiCharge[]>('/api/wifi/charges'),
        apiRequest<WifiPayment[]>('/api/wifi/payments'),
      ]);
      setLocations(locs);
      setSubscribers(subs);
      setCharges(chgs);
      setPayments(pays);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to load Wi-Fi records.');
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

  useLiveSync('wifi', loadData);

  const activeLocations = useMemo(
    () => locations.filter((l) => !l.is_archived),
    [locations]
  );

  const filteredSubscribers = useMemo(() => {
    return subscribers.filter(
      (s) => selectedLocationId == null || s.location_id === selectedLocationId
    );
  }, [subscribers, selectedLocationId]);

  const filteredCharges = useMemo(() => {
    return charges.filter((c) => {
      if (selectedLocationId != null && c.location_id !== selectedLocationId) return false;
      if (selectedMonth && c.billing_month !== selectedMonth) return false;
      return true;
    });
  }, [charges, selectedLocationId, selectedMonth]);

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      if (selectedMonth && !p.payment_date.startsWith(selectedMonth)) return false;
      if (selectedLocationId != null) {
        const sub = subscribers.find((s) => s.id === p.subscriber_id);
        if (sub && sub.location_id !== selectedLocationId) return false;
      }
      return true;
    });
  }, [payments, selectedMonth, selectedLocationId, subscribers]);

  const totalSubscribers = filteredSubscribers.length;
  const activeSubscribers = filteredSubscribers.filter((s) => s.status === 'Active').length;
  const inactiveSubscribers = filteredSubscribers.filter((s) => s.status !== 'Active').length;
  const monthlyCollections = roundCurrency(
    filteredPayments.reduce((acc, p) => acc + Number(p.amount || 0), 0)
  );
  const outstandingBalances = roundCurrency(
    filteredCharges.reduce((acc, c) => acc + Number(c.remaining_balance || 0), 0)
  );

  // Location handlers
  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locName.trim()) {
      setLocError('Location / barangay name is required.');
      return;
    }
    setLocError('');
    try {
      if (editingLoc) {
        await apiRequest(`/api/wifi/locations/${editingLoc.id}`, {
          method: 'PUT',
          body: JSON.stringify({name: locName.trim(), notes: locNotes.trim()}),
        });
      } else {
        await apiRequest('/api/wifi/locations', {
          method: 'POST',
          body: JSON.stringify({name: locName.trim(), notes: locNotes.trim()}),
        });
      }
      setEditingLoc(null);
      setLocName('');
      setLocNotes('');
      await loadData();
    } catch (err) {
      setLocError(err instanceof Error ? err.message : 'Failed to save location.');
    }
  };

  // Subscriber handlers
  const openAddSubscriber = () => {
    setEditingSub(null);
    setSubName('');
    setSubContact('');
    setSubAddress('');
    setSubLocId(String(selectedLocationId ?? activeLocations[0]?.id ?? ''));
    setSubFee('');
    setSubInstallDate(getCurrentDateStr());
    setSubStatus('Active');
    setSubRemarks('');
    setSubError('');
    setSubModalOpen(true);
  };

  const openEditSubscriber = (s: WifiSubscriber) => {
    setEditingSub(s);
    setSubName(s.full_name);
    setSubContact(s.contact_number);
    setSubAddress(s.address);
    setSubLocId(String(s.location_id));
    setSubFee(String(s.monthly_fee));
    setSubInstallDate(s.installation_date);
    setSubStatus(s.status);
    setSubRemarks(s.remarks);
    setSubError('');
    setSubModalOpen(true);
  };

  const handleSaveSubscriber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subName.trim()) {
      setSubError('Full name is required.');
      return;
    }
    if (!subLocId) {
      setSubError('Assigned branch/barangay is required.');
      return;
    }
    if (!Number(subFee) || Number(subFee) <= 0) {
      setSubError('Monthly subscription fee must be greater than zero.');
      return;
    }
    setSavingSub(true);
    setSubError('');
    try {
      const payload = {
        full_name: subName.trim(),
        contact_number: subContact.trim(),
        address: subAddress.trim(),
        location_id: Number(subLocId),
        monthly_fee: Number(subFee),
        installation_date: subInstallDate,
        status: subStatus,
        remarks: subRemarks.trim(),
      };
      if (editingSub) {
        await apiRequest(`/api/wifi/subscribers/${editingSub.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/wifi/subscribers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setSubModalOpen(false);
      await loadData();
    } catch (err) {
      setSubError(err instanceof Error ? err.message : 'Failed to save subscriber.');
    } finally {
      setSavingSub(false);
    }
  };

  const handleGenerateMonthlyBilling = async () => {
    try {
      const res = await apiRequest<{created: number}>('/api/wifi/charges', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'generate_monthly',
          location_id: selectedLocationId,
          billing_month: selectedMonth,
          due_date: `${selectedMonth}-05`,
        }),
      });
      await loadData();
      setNotice(
        res.created > 0
          ? `Generated ${res.created} monthly bill(s) for ${formatMonthYear(selectedMonth)}.`
          : `All active subscribers already have bills for ${formatMonthYear(selectedMonth)}.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to generate Wi-Fi bills.');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError('Payment amount must be greater than zero.');
      return;
    }
    if (amt > payTarget.remaining_balance + 0.001) {
      setPayError(
        `Amount cannot exceed remaining balance of ${formatPeso(payTarget.remaining_balance)}.`
      );
      return;
    }
    setSavingPay(true);
    setPayError('');
    try {
      const res = await submitWithOfflineSupport({
        endpoint: '/api/wifi/payments',
        offlineType: 'wifi_payment',
        label: `Wi-Fi Payment · ${payTarget.subscriber_name}`,
        amount: amt,
        payload: {
          charge_id: payTarget.id,
          amount: amt,
          payment_date: payDate,
          payment_method: payMethod,
          remarks: payRemarks.trim(),
        },
      });
      setPayTarget(null);
      if (res.queuedOffline) {
        setNotice(
          'Payment saved offline (Pending Sync). It will sync when internet returns.'
        );
      } else {
        await loadData();
        setNotice('Wi-Fi payment recorded.');
      }
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Failed to save payment.');
    } finally {
      setSavingPay(false);
    }
  };

  return (
    <ModuleShell
      appTitle={settings.app_title}
      moduleName="Wi-Fi"
      tabs={WIFI_TABS}
      activeTab={activeTab}
      onChangeTab={setActiveTab}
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

      {/* Location & Month Filter Bar with visible + Add Location button */}
      <div className="mb-6 bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
          <div>
            <label
              htmlFor="wifi-location-filter"
              className="block text-xs font-semibold text-[#6B5E52] mb-1"
            >
              Location / Barangay
            </label>
            <select
              id="wifi-location-filter"
              value={selectedLocationId ?? ''}
              onChange={(e) =>
                setSelectedLocationId(e.target.value ? Number(e.target.value) : null)
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base font-medium"
            >
              <option value="">All Locations ({activeLocations.length})</option>
              {activeLocations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="wifi-month-filter"
              className="block text-xs font-semibold text-[#6B5E52] mb-1"
            >
              Billing Month
            </label>
            <input
              id="wifi-month-filter"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingLoc(null);
            setLocName('');
            setLocNotes('');
            setLocError('');
            setLocModalOpen(true);
          }}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] bg-[#F7F3EC] hover:bg-[#EFE8DC] text-sm font-semibold text-[#2E2620] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 text-[#4D6B53]" />
          Add / Manage Locations
        </button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-[#6B5E52]">Loading Wi-Fi records...</div>
      ) : activeTab === 'dashboard' ? (
        <div className="space-y-6">
          {activeLocations.length === 0 && (
            <EmptyState
              icon={<Wifi className="w-6 h-6" />}
              title="Add Your First Wi-Fi Location"
              description="Add your barangay or branch locations (such as your original barangay, Baloy, Taguanao, or Dinagat Islands) to start registering subscribers."
              actionLabel="+ Add Location"
              onAction={() => setLocModalOpen(true)}
            />
          )}

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5">
              <p className="text-xs sm:text-sm font-medium text-[#6B5E52]">Total Subscribers</p>
              <p className="text-2xl sm:text-3xl font-bold text-[#2E2620] tabular-nums mt-1.5">
                {totalSubscribers}
              </p>
            </div>
            <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5">
              <p className="text-xs sm:text-sm font-medium text-[#6B5E52]">Active Subscribers</p>
              <p className="text-2xl sm:text-3xl font-bold text-[#2E6F40] tabular-nums mt-1.5">
                {activeSubscribers}
              </p>
            </div>
            <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5">
              <p className="text-xs sm:text-sm font-medium text-[#6B5E52]">
                Disconnected / Suspended
              </p>
              <p className="text-2xl sm:text-3xl font-bold text-[#9A5B13] tabular-nums mt-1.5">
                {inactiveSubscribers}
              </p>
            </div>
            <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5">
              <p className="text-xs sm:text-sm font-medium text-[#6B5E52]">
                Monthly Collections
              </p>
              <p className="text-xl sm:text-2xl font-bold text-[#2E6F40] tabular-nums mt-1.5">
                {formatPeso(monthlyCollections)}
              </p>
            </div>
            <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 col-span-2 lg:col-span-1">
              <p className="text-xs sm:text-sm font-medium text-[#6B5E52]">
                Outstanding Balances
              </p>
              <p className="text-xl sm:text-2xl font-bold text-[#9A5B13] tabular-nums mt-1.5">
                {formatPeso(outstandingBalances)}
              </p>
            </div>
          </div>

          <section className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#2E2620]">
                Subscriber Counts by Location
              </h2>
              <button
                type="button"
                onClick={() => setLocModalOpen(true)}
                className="text-sm font-semibold text-[#4D6B53] inline-flex items-center gap-1"
              >
                <Plus className="w-4 h-4" />
                Add Location
              </button>
            </div>
            {activeLocations.length === 0 ? (
              <p className="text-sm text-[#6B5E52]">No locations added yet.</p>
            ) : (
              <div className="divide-y divide-[#EFE8DC]">
                {activeLocations.map((loc) => (
                  <div key={loc.id} className="py-3 flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2 font-semibold text-[#2E2620]">
                      <MapPin className="w-4 h-4 text-[#4D6B53]" />
                      <span>{loc.name}</span>
                    </div>
                    <span className="text-[#6B5E52] tabular-nums">
                      <strong className="text-[#2E6F40]">{loc.active_count ?? 0}</strong> active /{' '}
                      {loc.subscriber_count ?? 0} total
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : activeTab === 'subscribers' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openAddSubscriber}
              disabled={activeLocations.length === 0}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              Add Subscriber
            </button>
          </div>

          {filteredSubscribers.length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="No subscribers yet"
              description="Add Wi-Fi subscribers with their barangay location, monthly fee, installation date, and connection status."
              actionLabel={activeLocations.length > 0 ? 'Add Subscriber' : undefined}
              onAction={activeLocations.length > 0 ? openAddSubscriber : undefined}
            />
          ) : (
            <div className="space-y-3">
              {filteredSubscribers.map((sub) => {
                const badge =
                  sub.status === 'Active'
                    ? 'bg-[#E8F3EB] text-[#2E6F40]'
                    : sub.status === 'Suspended'
                    ? 'bg-[#FBF3E4] text-[#9A5B13]'
                    : 'bg-[#FDECEC] text-[#A63A3A]';
                return (
                  <div
                    key={sub.id}
                    className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-[#2E2620]">{sub.full_name}</h3>
                        <span className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold ${badge}`}>
                          {sub.status}
                        </span>
                      </div>
                      <p className="text-sm text-[#6B5E52]">
                        {sub.location_name}
                        {sub.address ? ` · ${sub.address}` : ''}
                        {sub.contact_number ? ` · ${sub.contact_number}` : ''}
                      </p>
                      <p className="text-sm text-[#4A3F36] tabular-nums">
                        Fee: <strong>{formatPeso(sub.monthly_fee)}</strong>/mo · Installed{' '}
                        {formatReadableDate(sub.installation_date)}
                      </p>
                      {sub.remarks && <p className="text-xs text-[#8A7C6E]">{sub.remarks}</p>}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditSubscriber(sub)}
                        aria-label={`Edit ${sub.full_name}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/wifi/subscribers/${sub.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({is_archived: 1}),
                          });
                          await loadData();
                        }}
                        aria-label={`Archive ${sub.full_name}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC]"
                      >
                        <Archive className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteSubTarget(sub)}
                        aria-label={`Delete ${sub.full_name}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#FDECEC] hover:text-[#A63A3A]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Billing & Collections */
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#2E2620]">
              Bills for {formatMonthYear(selectedMonth)}
            </h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleGenerateMonthlyBilling}
                disabled={activeSubscribers === 0}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold disabled:opacity-50"
              >
                Generate Month Bills
              </button>
              <button
                type="button"
                onClick={() => {
                  const first = filteredSubscribers[0];
                  setChargeSubId(first ? String(first.id) : '');
                  setChargeAmt(first ? String(first.monthly_fee) : '');
                  setChargeDue(`${selectedMonth}-05`);
                  setChargeError('');
                  setSingleChargeOpen(true);
                }}
                disabled={filteredSubscribers.length === 0}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] bg-[#FFFDF9] hover:bg-[#EFE8DC] text-sm font-semibold disabled:opacity-50"
              >
                + Single Bill
              </button>
            </div>
          </div>

          {filteredCharges.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="w-6 h-6" />}
              title={`No Wi-Fi bills for ${formatMonthYear(selectedMonth)}`}
              description="Generate monthly bills for active subscribers or add a single bill."
              actionLabel={activeSubscribers > 0 ? 'Generate Month Bills' : undefined}
              onAction={activeSubscribers > 0 ? handleGenerateMonthlyBilling : undefined}
            />
          ) : (
            <div className="space-y-3">
              {filteredCharges.map((chg) => {
                const badge =
                  chg.status === 'Paid'
                    ? 'bg-[#E8F3EB] text-[#2E6F40]'
                    : chg.status === 'Partial'
                    ? 'bg-[#FBF3E4] text-[#9A5B13]'
                    : 'bg-[#FDECEC] text-[#A63A3A]';
                return (
                  <div
                    key={chg.id}
                    className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-[#2E2620]">
                          {chg.subscriber_name}
                        </h3>
                        <span className="text-xs text-[#6B5E52]">· {chg.location_name}</span>
                        <span className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold ${badge}`}>
                          {chg.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
                        <span>
                          Due: <strong>{formatPeso(chg.amount_due)}</strong>
                        </span>
                        <span>
                          Paid: <strong className="text-[#2E6F40]">{formatPeso(chg.amount_paid)}</strong>
                        </span>
                        <span>
                          Balance:{' '}
                          <strong
                            className={
                              chg.remaining_balance > 0 ? 'text-[#9A5B13]' : 'text-[#2E6F40]'
                            }
                          >
                            {formatPeso(chg.remaining_balance)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {chg.remaining_balance > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayTarget(chg);
                          setPayAmount(String(chg.remaining_balance));
                          setPayDate(getCurrentDateStr());
                          setPayMethod(settings.payment_methods[0] || 'Cash');
                          setPayRemarks('');
                          setPayError('');
                        }}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold shrink-0"
                      >
                        Record Payment
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {filteredPayments.length > 0 && (
            <section className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5 space-y-3">
              <h3 className="text-base font-bold text-[#2E2620]">
                Payment History ({formatMonthYear(selectedMonth)})
              </h3>
              <div className="divide-y divide-[#EFE8DC]">
                {filteredPayments.map((p) => (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <p className="font-semibold text-[#2E2620]">{p.subscriber_name}</p>
                      <p className="text-xs text-[#6B5E52]">
                        {formatReadableDate(p.payment_date)} · {p.payment_method}
                        {p.remarks ? ` · ${p.remarks}` : ''}
                      </p>
                    </div>
                    <span className="font-bold text-[#2E6F40] tabular-nums">
                      {formatPeso(p.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Location Manager Modal */}
      <Modal
        open={locModalOpen}
        onClose={() => setLocModalOpen(false)}
        title="Wi-Fi Locations / Barangays"
        subtitle="Add, edit, or archive the barangays and areas you serve."
      >
        <form
          onSubmit={handleSaveLocation}
          className="p-4 rounded-2xl bg-[#F7F3EC] border border-[#E2D9CB] space-y-3"
        >
          {locError && (
            <div className="p-2.5 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{locError}</div>
          )}
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">
              Location / Barangay Name *
            </label>
            <input
              type="text"
              value={locName}
              onChange={(e) => setLocName(e.target.value)}
              placeholder="e.g. Baloy, Taguanao, Dinagat Islands"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Notes</label>
            <input
              type="text"
              value={locNotes}
              onChange={(e) => setLocNotes(e.target.value)}
              placeholder="Optional branch notes"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="flex justify-end gap-2">
            {editingLoc && (
              <button
                type="button"
                onClick={() => {
                  setEditingLoc(null);
                  setLocName('');
                  setLocNotes('');
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] bg-white text-sm"
              >
                Cancel Edit
              </button>
            )}
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {editingLoc ? 'Update Location' : 'Add Location'}
            </button>
          </div>
        </form>

        <div className="space-y-2">
          {locations.map((loc) => (
            <div
              key={loc.id}
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 ${
                loc.is_archived ? 'bg-[#F4EFE6] opacity-75' : 'bg-white'
              } border-[#E2D9CB]`}
            >
              <div>
                <p className="text-sm font-semibold text-[#2E2620]">
                  {loc.name}
                  {loc.is_archived ? ' · Archived' : ''}
                </p>
                {loc.notes && <p className="text-xs text-[#6B5E52]">{loc.notes}</p>}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditingLoc(loc);
                    setLocName(loc.name);
                    setLocNotes(loc.notes);
                  }}
                  aria-label={`Edit ${loc.name}`}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#EFE8DC]"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/wifi/locations/${loc.id}`, {
                      method: 'PUT',
                      body: JSON.stringify({is_archived: loc.is_archived ? 0 : 1}),
                    });
                    await loadData();
                  }}
                  aria-label={loc.is_archived ? `Restore ${loc.name}` : `Archive ${loc.name}`}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#EFE8DC]"
                >
                  {loc.is_archived ? (
                    <RotateCcw className="w-4 h-4" />
                  ) : (
                    <Archive className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteLocTarget(loc)}
                  aria-label={`Delete ${loc.name}`}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#FDECEC] text-[#A63A3A]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* Subscriber Form Modal */}
      <Modal
        open={subModalOpen}
        onClose={() => setSubModalOpen(false)}
        title={editingSub ? `Edit ${editingSub.full_name}` : 'Add Subscriber'}
      >
        <form onSubmit={handleSaveSubscriber} className="space-y-4">
          {subError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{subError}</div>
          )}
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Full Name *</label>
            <input
              type="text"
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Contact Number
              </label>
              <input
                type="text"
                value={subContact}
                onChange={(e) => setSubContact(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Assigned Branch / Barangay *
              </label>
              <select
                value={subLocId}
                onChange={(e) => setSubLocId(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                <option value="">Select location...</option>
                {activeLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Address</label>
            <input
              type="text"
              value={subAddress}
              onChange={(e) => setSubAddress(e.target.value)}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Monthly Fee (₱) *
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={subFee}
                onChange={(e) => setSubFee(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Installation Date *
              </label>
              <input
                type="date"
                value={subInstallDate}
                onChange={(e) => setSubInstallDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Status</label>
              <select
                value={subStatus}
                onChange={(e) => setSubStatus(e.target.value as SubscriberStatus)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                <option value="Active">Active</option>
                <option value="Disconnected">Disconnected</option>
                <option value="Suspended">Suspended</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Remarks</label>
            <input
              type="text"
              value={subRemarks}
              onChange={(e) => setSubRemarks(e.target.value)}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSubModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingSub}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold disabled:opacity-60"
            >
              {savingSub ? 'Saving...' : 'Save Subscriber'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Single Wi-Fi Bill Modal */}
      <Modal
        open={singleChargeOpen}
        onClose={() => setSingleChargeOpen(false)}
        title="Add Single Wi-Fi Bill"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setChargeError('');
            try {
              await apiRequest('/api/wifi/charges', {
                method: 'POST',
                body: JSON.stringify({
                  subscriber_id: Number(chargeSubId),
                  billing_month: selectedMonth,
                  amount_due: Number(chargeAmt),
                  due_date: chargeDue,
                }),
              });
              setSingleChargeOpen(false);
              await loadData();
            } catch (err) {
              setChargeError(err instanceof Error ? err.message : 'Failed to create bill.');
            }
          }}
          className="space-y-4"
        >
          {chargeError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{chargeError}</div>
          )}
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Subscriber *</label>
            <select
              value={chargeSubId}
              onChange={(e) => {
                setChargeSubId(e.target.value);
                const s = subscribers.find((x) => x.id === Number(e.target.value));
                if (s) setChargeAmt(String(s.monthly_fee));
              }}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            >
              {filteredSubscribers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({formatPeso(s.monthly_fee)})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Amount Due (₱)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={chargeAmt}
                onChange={(e) => setChargeAmt(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Due Date</label>
              <input
                type="date"
                value={chargeDue}
                onChange={(e) => setChargeDue(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSingleChargeOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] text-white font-semibold"
            >
              Create Bill
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Wi-Fi Payment Modal */}
      <Modal
        open={!!payTarget}
        onClose={() => setPayTarget(null)}
        title="Record Wi-Fi Payment"
        subtitle={
          payTarget
            ? `${payTarget.subscriber_name} · ${formatMonthYear(payTarget.billing_month)}`
            : undefined
        }
      >
        {payTarget && (
          <form onSubmit={handleRecordPayment} className="space-y-4">
            {payError && (
              <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{payError}</div>
            )}
            <div className="p-3.5 rounded-xl bg-[#F7F3EC] border border-[#E2D9CB] text-sm flex justify-between tabular-nums">
              <span>Remaining Balance</span>
              <strong className="text-[#9A5B13]">{formatPeso(payTarget.remaining_balance)}</strong>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                  Amount Paid (₱) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={payTarget.remaining_balance}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                  Payment Date *
                </label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Payment Method *
              </label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                {settings.payment_methods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Remarks</label>
              <input
                type="text"
                value={payRemarks}
                onChange={(e) => setPayRemarks(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPay}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white font-semibold"
              >
                {savingPay ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteLocTarget}
        onClose={() => setDeleteLocTarget(null)}
        onConfirm={async () => {
          if (!deleteLocTarget) return;
          try {
            await apiRequest(`/api/wifi/locations/${deleteLocTarget.id}`, {method: 'DELETE'});
            setDeleteLocTarget(null);
            await loadData();
          } catch (err) {
            setDeleteLocTarget(null);
            setNotice(err instanceof Error ? err.message : 'Cannot delete location.');
          }
        }}
        title="Delete Location"
        message={`Delete "${deleteLocTarget?.name}"? Locations with subscribers cannot be deleted and should be archived instead.`}
        confirmLabel="Delete Location"
        destructive
      />

      <ConfirmDialog
        open={!!deleteSubTarget}
        onClose={() => setDeleteSubTarget(null)}
        onConfirm={async () => {
          if (!deleteSubTarget) return;
          try {
            await apiRequest(`/api/wifi/subscribers/${deleteSubTarget.id}`, {method: 'DELETE'});
            setDeleteSubTarget(null);
            await loadData();
          } catch (err) {
            setDeleteSubTarget(null);
            setNotice(err instanceof Error ? err.message : 'Cannot delete subscriber.');
          }
        }}
        title="Delete Subscriber"
        message={`Delete "${deleteSubTarget?.full_name}"? Subscribers with billing history cannot be deleted and should be archived instead.`}
        confirmLabel="Delete Subscriber"
        destructive
      />
    </ModuleShell>
  );
};
