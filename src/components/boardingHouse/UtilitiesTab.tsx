import React, {useMemo, useState} from 'react';
import {Droplets, MoreVertical, Plus, Trash2, Zap} from 'lucide-react';
import type {
  BhElectricityReading,
  BhProperty,
  BhRoom,
  BhTenant,
  BhWaterBill,
  WaterAllocationMethod,
} from '../../types/business';
import {apiRequest} from '../../lib/api';
import {
  calculateElectricityUsageAndCharge,
  formatMonthYear,
  formatPeso,
  formatReadableDate,
  getCurrentDateStr,
  getCurrentMonthStr,
} from '../../lib/businessLogic';
import {Modal} from '../ui/Modal';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import {EmptyState} from '../ui/EmptyState';

interface UtilitiesTabProps {
  properties: BhProperty[];
  selectedPropertyId: number | null;
  rooms: BhRoom[];
  tenants: BhTenant[];
  electricityReadings: BhElectricityReading[];
  waterBills: BhWaterBill[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
}

const ALLOCATION_LABELS: Record<WaterAllocationMethod, string> = {
  equal_occupied_rooms: 'Equal across occupied rooms',
  equal_all_rooms: 'Equal across all rooms',
  per_tenant: 'Equal per active tenant',
  manual: 'Manual amount per room',
};

export const UtilitiesTab: React.FC<UtilitiesTabProps> = ({
  properties,
  selectedPropertyId,
  rooms,
  tenants,
  electricityReadings,
  waterBills,
  onRefresh,
  onNotice,
}) => {
  const [subView, setSubView] = useState<'electricity' | 'water'>('electricity');

  // Electricity form state
  const [elecModalOpen, setElecModalOpen] = useState(false);
  const [elecPropId, setElecPropId] = useState('');
  const [elecRoomId, setElecRoomId] = useState('');
  const [readingDate, setReadingDate] = useState(getCurrentDateStr());
  const [elecMonth, setElecMonth] = useState(getCurrentMonthStr());
  const [prevReading, setPrevReading] = useState('');
  const [currReading, setCurrReading] = useState('');
  const [ratePerKwh, setRatePerKwh] = useState('12');
  const [elecRemarks, setElecRemarks] = useState('');
  const [elecError, setElecError] = useState('');
  const [savingElec, setSavingElec] = useState(false);

  // Three-dot menu & delete confirmation
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [deleteReadingTarget, setDeleteReadingTarget] = useState<BhElectricityReading | null>(
    null
  );
  const [blockedDeleteMessage, setBlockedDeleteMessage] = useState<string | null>(null);

  // Pay utility reading modal
  const [payElecTarget, setPayElecTarget] = useState<BhElectricityReading | null>(null);
  const [payElecAmt, setPayElecAmt] = useState('');
  const [payElecDate, setPayElecDate] = useState(getCurrentDateStr());

  // Water bill form state
  const [waterModalOpen, setWaterModalOpen] = useState(false);
  const [waterPropId, setWaterPropId] = useState('');
  const [waterMonth, setWaterMonth] = useState(getCurrentMonthStr());
  const [waterBillDate, setWaterBillDate] = useState(getCurrentDateStr());
  const [waterTotal, setWaterTotal] = useState('');
  const [waterMethod, setWaterMethod] = useState<WaterAllocationMethod>('equal_occupied_rooms');
  const [waterNotes, setWaterNotes] = useState('');
  const [manualAmounts, setManualAmounts] = useState<Record<number, string>>({});
  const [waterError, setWaterError] = useState('');
  const [savingWater, setSavingWater] = useState(false);
  const [deleteWaterTarget, setDeleteWaterTarget] = useState<BhWaterBill | null>(null);

  const filteredReadings = useMemo(
    () =>
      electricityReadings.filter(
        (r) => selectedPropertyId == null || r.property_id === selectedPropertyId
      ),
    [electricityReadings, selectedPropertyId]
  );

  const filteredWater = useMemo(
    () =>
      waterBills.filter(
        (w) => selectedPropertyId == null || w.property_id === selectedPropertyId
      ),
    [waterBills, selectedPropertyId]
  );

  const elecRooms = useMemo(() => {
    const pid = Number(elecPropId);
    return rooms.filter((r) => r.property_id === pid && !r.is_archived);
  }, [rooms, elecPropId]);

  const waterRooms = useMemo(() => {
    const pid = Number(waterPropId);
    return rooms.filter((r) => r.property_id === pid && !r.is_archived);
  }, [rooms, waterPropId]);

  const liveElectricityPreview = useMemo(() => {
    const p = Number(prevReading);
    const c = Number(currReading);
    const r = Number(ratePerKwh);
    if (!Number.isFinite(p) || !Number.isFinite(c) || !Number.isFinite(r) || c < p) {
      return null;
    }
    try {
      return calculateElectricityUsageAndCharge(p, c, r);
    } catch {
      return null;
    }
  }, [prevReading, currReading, ratePerKwh]);

  const openAddElectricity = () => {
    const pid = String(selectedPropertyId ?? properties.find((p) => !p.is_archived)?.id ?? '');
    setElecPropId(pid);
    setElecRoomId('');
    setReadingDate(getCurrentDateStr());
    setElecMonth(getCurrentMonthStr());
    setPrevReading('');
    setCurrReading('');
    setRatePerKwh('12');
    setElecRemarks('');
    setElecError('');
    setElecModalOpen(true);
  };

  const handleRoomSelectForElec = (rid: string) => {
    setElecRoomId(rid);
    const roomNumId = Number(rid);
    if (roomNumId) {
      const latest = electricityReadings.find((e) => e.room_id === roomNumId);
      if (latest) {
        setPrevReading(String(latest.current_reading));
        setRatePerKwh(String(latest.rate_per_kwh));
      } else {
        setPrevReading('0');
      }
    }
  };

  const handleSaveElectricity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!elecPropId || !elecRoomId) {
      setElecError('Property and room are required.');
      return;
    }
    setSavingElec(true);
    setElecError('');
    try {
      await apiRequest('/api/bh/electricity', {
        method: 'POST',
        body: JSON.stringify({
          property_id: Number(elecPropId),
          room_id: Number(elecRoomId),
          reading_date: readingDate,
          billing_month: elecMonth,
          previous_reading: Number(prevReading),
          current_reading: Number(currReading),
          rate_per_kwh: Number(ratePerKwh),
          remarks: elecRemarks.trim(),
        }),
      });
      setElecModalOpen(false);
      await onRefresh();
    } catch (err) {
      setElecError(err instanceof Error ? err.message : 'Failed to save meter reading.');
    } finally {
      setSavingElec(false);
    }
  };

  const handleConfirmDeleteReading = async () => {
    if (!deleteReadingTarget) return;
    try {
      await apiRequest(`/api/bh/electricity/${deleteReadingTarget.id}`, {method: 'DELETE'});
      setDeleteReadingTarget(null);
      await onRefresh();
      onNotice('Meter reading deleted.');
    } catch (err) {
      setDeleteReadingTarget(null);
      setBlockedDeleteMessage(
        err instanceof Error ? err.message : 'Unable to delete this meter reading.'
      );
    }
  };

  const handlePayElectricity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payElecTarget) return;
    try {
      await apiRequest(`/api/bh/electricity/${payElecTarget.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payElecAmt),
          paid_date: payElecDate,
        }),
      });
      setPayElecTarget(null);
      await onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to record payment.');
    }
  };

  const openAddWater = () => {
    const pid = String(selectedPropertyId ?? properties.find((p) => !p.is_archived)?.id ?? '');
    setWaterPropId(pid);
    setWaterMonth(getCurrentMonthStr());
    setWaterBillDate(getCurrentDateStr());
    setWaterTotal('');
    setWaterMethod('equal_occupied_rooms');
    setWaterNotes('');
    setManualAmounts({});
    setWaterError('');
    setWaterModalOpen(true);
  };

  const handleSaveWater = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waterPropId) {
      setWaterError('Please select a property.');
      return;
    }
    setSavingWater(true);
    setWaterError('');
    try {
      const manualEntries =
        waterMethod === 'manual'
          ? waterRooms.map((r) => {
              const t = tenants.find(
                (x) => x.room_id === r.id && !x.move_out_date && !x.is_archived
              );
              return {
                room_id: r.id,
                tenant_id: t ? t.id : null,
                amount: Number(manualAmounts[r.id] || 0),
              };
            })
          : undefined;

      await apiRequest('/api/bh/water', {
        method: 'POST',
        body: JSON.stringify({
          property_id: Number(waterPropId),
          billing_month: waterMonth,
          total_amount: Number(waterTotal),
          allocation_method: waterMethod,
          bill_date: waterBillDate,
          notes: waterNotes.trim(),
          manual_entries: manualEntries,
        }),
      });
      setWaterModalOpen(false);
      await onRefresh();
    } catch (err) {
      setWaterError(err instanceof Error ? err.message : 'Failed to save water bill.');
    } finally {
      setSavingWater(false);
    }
  };

  const handleMarkWaterSharePaid = async (allocId: number, remaining: number) => {
    try {
      await apiRequest(`/api/bh/water/allocations/${allocId}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          amount: remaining,
          paid_date: getCurrentDateStr(),
        }),
      });
      await onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to mark share paid.');
    }
  };

  const handleDeleteWaterBill = async () => {
    if (!deleteWaterTarget) return;
    try {
      await apiRequest(`/api/bh/water/${deleteWaterTarget.id}`, {method: 'DELETE'});
      setDeleteWaterTarget(null);
      await onRefresh();
    } catch (err) {
      setDeleteWaterTarget(null);
      onNotice(err instanceof Error ? err.message : 'Cannot delete water bill.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[#EFE8DC] border border-[#E2D9CB] self-start">
          <button
            type="button"
            onClick={() => setSubView('electricity')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subView === 'electricity'
                ? 'bg-[#FFFDF9] text-[#2E2620] shadow-xs'
                : 'text-[#6B5E52] hover:text-[#2E2620]'
            }`}
          >
            <Zap className="w-4 h-4" />
            Electricity Meters
          </button>
          <button
            type="button"
            onClick={() => setSubView('water')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subView === 'water'
                ? 'bg-[#FFFDF9] text-[#2E2620] shadow-xs'
                : 'text-[#6B5E52] hover:text-[#2E2620]'
            }`}
          >
            <Droplets className="w-4 h-4" />
            Shared Water
          </button>
        </div>

        {subView === 'electricity' ? (
          <button
            type="button"
            onClick={openAddElectricity}
            disabled={rooms.length === 0}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Record Meter Reading
          </button>
        ) : (
          <button
            type="button"
            onClick={openAddWater}
            disabled={rooms.length === 0}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Shared Water Bill
          </button>
        )}
      </div>

      {subView === 'electricity' ? (
        filteredReadings.length === 0 ? (
          <EmptyState
            icon={<Zap className="w-6 h-6" />}
            title="No electricity readings recorded"
            description="Record room meter readings to automatically calculate usage (kWh) and charges."
            actionLabel={rooms.length > 0 ? 'Record Meter Reading' : undefined}
            onAction={rooms.length > 0 ? openAddElectricity : undefined}
          />
        ) : (
          <div className="space-y-3">
            {filteredReadings.map((reading) => {
              const remaining = Math.max(
                0,
                Number(reading.calculated_charge) - Number(reading.amount_paid)
              );
              const badgeStyle =
                reading.payment_status === 'Paid'
                  ? 'bg-[#E8F3EB] text-[#2E6F40]'
                  : reading.payment_status === 'Partial'
                  ? 'bg-[#FBF3E4] text-[#9A5B13]'
                  : 'bg-[#FDECEC] text-[#A63A3A]';

              return (
                <div
                  key={reading.id}
                  className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-[#2E2620]">
                        Room {reading.room_number} · {formatMonthYear(reading.billing_month)}
                      </h3>
                      <span className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold ${badgeStyle}`}>
                        {reading.payment_status}
                      </span>
                    </div>
                    <p className="text-sm text-[#6B5E52] tabular-nums">
                      Reading Date: {formatReadableDate(reading.reading_date)} · Meter:{' '}
                      {reading.previous_reading} → {reading.current_reading} ({reading.usage_kwh} kWh
                      @ {formatPeso(reading.rate_per_kwh)}/kWh)
                    </p>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm pt-1 tabular-nums">
                      <span>
                        Charge: <strong>{formatPeso(reading.calculated_charge)}</strong>
                      </span>
                      <span>
                        Paid: <strong className="text-[#2E6F40]">{formatPeso(reading.amount_paid)}</strong>
                      </span>
                      {remaining > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayElecTarget(reading);
                            setPayElecAmt(String(remaining));
                            setPayElecDate(getCurrentDateStr());
                          }}
                          className="text-sm font-semibold text-[#4D6B53] underline underline-offset-2"
                        >
                          Record Payment
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Far-right vertical three-dot menu with ONLY "Delete Reading" */}
                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setOpenMenuId(openMenuId === reading.id ? null : reading.id)}
                      aria-label={`Actions for Room ${reading.room_number} reading on ${formatReadableDate(
                        reading.reading_date
                      )}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC] hover:text-[#2E2620]"
                    >
                      <MoreVertical className="w-5 h-5" />
                    </button>

                    {openMenuId === reading.id && (
                      <div
                        role="menu"
                        className="absolute right-0 top-12 z-20 w-44 rounded-xl bg-[#FFFDF9] border border-[#D4C9B8] shadow-lg py-1"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            setDeleteReadingTarget(reading);
                          }}
                          className="w-full min-h-[44px] px-4 py-2 text-left text-sm font-semibold text-[#A63A3A] hover:bg-[#FDECEC]"
                        >
                          Delete Reading
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : filteredWater.length === 0 ? (
        <EmptyState
          icon={<Droplets className="w-6 h-6" />}
          title="No shared water bills yet"
          description="Record a property-level water bill and choose how to allocate the cost across rooms or tenants."
          actionLabel={rooms.length > 0 ? 'Add Shared Water Bill' : undefined}
          onAction={rooms.length > 0 ? openAddWater : undefined}
        />
      ) : (
        <div className="space-y-4">
          {filteredWater.map((bill) => (
            <div
              key={bill.id}
              className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#2E2620]">
                    Water Bill · {formatMonthYear(bill.billing_month)}
                  </h3>
                  <p className="text-sm text-[#6B5E52] tabular-nums">
                    Bill Date: {formatReadableDate(bill.bill_date)} · Total:{' '}
                    <strong>{formatPeso(bill.total_amount)}</strong> · Method:{' '}
                    {ALLOCATION_LABELS[bill.allocation_method]}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteWaterTarget(bill)}
                  aria-label={`Delete water bill for ${formatMonthYear(bill.billing_month)}`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#FDECEC] hover:text-[#A63A3A]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="divide-y divide-[#EFE8DC] border border-[#E2D9CB] rounded-xl bg-white">
                {bill.allocations.map((alloc) => {
                  const remaining = Math.max(
                    0,
                    Number(alloc.allocated_amount) - Number(alloc.amount_paid)
                  );
                  return (
                    <div
                      key={alloc.id}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <div>
                        <span className="font-semibold text-[#2E2620]">
                          Room {alloc.room_number}
                        </span>
                        {alloc.tenant_name && (
                          <span className="text-[#6B5E52]"> · {alloc.tenant_name}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="font-semibold">{formatPeso(alloc.allocated_amount)}</span>
                        {alloc.payment_status === 'Paid' ? (
                          <span className="px-2 py-0.5 rounded-md bg-[#E8F3EB] text-[#2E6F40] text-xs font-semibold">
                            Paid
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleMarkWaterSharePaid(alloc.id, remaining)}
                            className="min-h-[36px] px-3 py-1 rounded-lg bg-[#4D6B53] hover:bg-[#3B5540] text-white text-xs font-semibold"
                          >
                            Mark Paid ({formatPeso(remaining)})
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Record Electricity Reading Modal */}
      <Modal
        open={elecModalOpen}
        onClose={() => setElecModalOpen(false)}
        title="Record Electricity Meter Reading"
      >
        <form onSubmit={handleSaveElectricity} className="space-y-4">
          {elecError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{elecError}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Property *</label>
              <select
                value={elecPropId}
                onChange={(e) => {
                  setElecPropId(e.target.value);
                  setElecRoomId('');
                }}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                <option value="">Select property...</option>
                {properties
                  .filter((p) => !p.is_archived)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Room *</label>
              <select
                value={elecRoomId}
                onChange={(e) => handleRoomSelectForElec(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                <option value="">Select room...</option>
                {elecRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    Room {r.room_number}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Reading Date *
              </label>
              <input
                type="date"
                value={readingDate}
                onChange={(e) => setReadingDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Billing Month *
              </label>
              <input
                type="month"
                value={elecMonth}
                onChange={(e) => setElecMonth(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Previous Reading
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={prevReading}
                onChange={(e) => setPrevReading(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Current Reading *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={currReading}
                onChange={(e) => setCurrReading(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Rate / kWh (₱)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={ratePerKwh}
                onChange={(e) => setRatePerKwh(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>

          {liveElectricityPreview && (
            <div className="p-3.5 rounded-xl bg-[#E8F3EB] border border-[#C6DFCC] text-sm flex justify-between tabular-nums">
              <span>Usage: {liveElectricityPreview.usageKwh} kWh</span>
              <strong className="text-[#2E6F40]">
                Calculated Charge: {formatPeso(liveElectricityPreview.calculatedCharge)}
              </strong>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Remarks</label>
            <input
              type="text"
              value={elecRemarks}
              onChange={(e) => setElecRemarks(e.target.value)}
              placeholder="Optional note"
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setElecModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingElec}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold disabled:opacity-60"
            >
              {savingElec ? 'Saving...' : 'Save Reading'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Pay Electricity Reading Modal */}
      <Modal
        open={!!payElecTarget}
        onClose={() => setPayElecTarget(null)}
        title="Record Electricity Payment"
      >
        {payElecTarget && (
          <form onSubmit={handlePayElectricity} className="space-y-4">
            <p className="text-sm text-[#6B5E52]">
              Room {payElecTarget.room_number} · {formatMonthYear(payElecTarget.billing_month)}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                  Amount (₱) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={payElecAmt}
                  onChange={(e) => setPayElecAmt(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                  Payment Date *
                </label>
                <input
                  type="date"
                  value={payElecDate}
                  onChange={(e) => setPayElecDate(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayElecTarget(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold"
              >
                Save Payment
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Add Shared Water Bill Modal */}
      <Modal
        open={waterModalOpen}
        onClose={() => setWaterModalOpen(false)}
        title="Add Shared Water Bill"
        subtitle="Allocate a property water bill across rooms or active tenants."
      >
        <form onSubmit={handleSaveWater} className="space-y-4">
          {waterError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{waterError}</div>
          )}
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Property *</label>
            <select
              value={waterPropId}
              onChange={(e) => setWaterPropId(e.target.value)}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            >
              <option value="">Select property...</option>
              {properties
                .filter((p) => !p.is_archived)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Billing Month *
              </label>
              <input
                type="month"
                value={waterMonth}
                onChange={(e) => setWaterMonth(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Bill Date *
              </label>
              <input
                type="date"
                value={waterBillDate}
                onChange={(e) => setWaterBillDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Total Bill (₱) *
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={waterTotal}
                onChange={(e) => setWaterTotal(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">
              Allocation Method *
            </label>
            <select
              value={waterMethod}
              onChange={(e) => setWaterMethod(e.target.value as WaterAllocationMethod)}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            >
              {(Object.entries(ALLOCATION_LABELS) as [WaterAllocationMethod, string][]).map(
                ([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                )
              )}
            </select>
          </div>

          {waterMethod === 'manual' && waterRooms.length > 0 && (
            <div className="p-3 rounded-xl bg-[#F7F3EC] border border-[#E2D9CB] space-y-2">
              <p className="text-xs font-semibold text-[#6B5E52]">
                Enter amount for each room (must sum to Total Bill):
              </p>
              {waterRooms.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">Room {r.room_number}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={manualAmounts[r.id] || ''}
                    onChange={(e) =>
                      setManualAmounts({...manualAmounts, [r.id]: e.target.value})
                    }
                    placeholder="0.00"
                    className="w-32 min-h-[40px] px-3 py-1 rounded-lg border border-[#D4C9B8] bg-white text-sm text-right"
                  />
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Notes</label>
            <input
              type="text"
              value={waterNotes}
              onChange={(e) => setWaterNotes(e.target.value)}
              placeholder="Optional water district reference"
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setWaterModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingWater}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold disabled:opacity-60"
            >
              {savingWater ? 'Saving...' : 'Allocate & Save'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteReadingTarget}
        onClose={() => setDeleteReadingTarget(null)}
        onConfirm={handleConfirmDeleteReading}
        title="Delete Meter Reading"
        message={
          deleteReadingTarget
            ? `Are you sure you want to delete the meter reading for Room ${deleteReadingTarget.room_number} dated ${formatReadableDate(
                deleteReadingTarget.reading_date
              )}?`
            : ''
        }
        confirmLabel="Delete Reading"
        destructive
      />

      <Modal
        open={!!blockedDeleteMessage}
        onClose={() => setBlockedDeleteMessage(null)}
        title="Cannot Delete Paid Reading"
        maxWidthClass="max-w-md"
      >
        <p className="text-base text-[#4A3F36] leading-relaxed">{blockedDeleteMessage}</p>
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={() => setBlockedDeleteMessage(null)}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] text-white font-semibold"
          >
            Understood
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteWaterTarget}
        onClose={() => setDeleteWaterTarget(null)}
        onConfirm={handleDeleteWaterBill}
        title="Delete Water Bill"
        message={`Delete the shared water bill for ${formatMonthYear(
          deleteWaterTarget?.billing_month
        )}? Bills with recorded payments cannot be deleted.`}
        confirmLabel="Delete Bill"
        destructive
      />
    </div>
  );
};
