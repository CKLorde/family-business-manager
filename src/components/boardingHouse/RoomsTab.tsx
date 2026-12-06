import React, {useMemo, useState} from 'react';
import {
  Archive,
  CreditCard,
  DoorOpen,
  Edit3,
  History,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  BhProperty,
  BhRentCharge,
  BhRentPayment,
  BhRoom,
  BhTenant,
  RoomStatus,
} from '../../types/business';
import {apiRequest, submitWithOfflineSupport} from '../../lib/api';
import {
  formatMonthYear,
  formatPeso,
  formatReadableDate,
  getCurrentDateStr,
  isCurrentOccupant,
} from '../../lib/businessLogic';
import {Modal} from '../ui/Modal';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import {EmptyState} from '../ui/EmptyState';

interface RoomsTabProps {
  properties: BhProperty[];
  selectedPropertyId: number | null;
  rooms: BhRoom[];
  tenants: BhTenant[];
  charges: BhRentCharge[];
  payments: BhRentPayment[];
  selectedMonth: string;
  onChangeMonth: (m: string) => void;
  paymentMethods: string[];
  subView?: 'rooms' | 'rent';
  onChangeSubView?: (view: 'rooms' | 'rent') => void;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
}

export const RoomsTab: React.FC<RoomsTabProps> = ({
  properties,
  selectedPropertyId,
  rooms,
  tenants,
  charges,
  payments,
  selectedMonth,
  onChangeMonth,
  paymentMethods,
  subView: controlledSubView,
  onChangeSubView,
  onRefresh,
  onNotice,
}) => {
  const [internalSubView, setInternalSubView] = useState<'rooms' | 'rent'>('rooms');
  const subView = controlledSubView ?? internalSubView;
  const setSubView = (view: 'rooms' | 'rent') => {
    setInternalSubView(view);
    onChangeSubView?.(view);
  };
  const [statusFilter, setStatusFilter] = useState<'All' | RoomStatus>('All');
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<BhRoom | null>(null);
  const [roomPropId, setRoomPropId] = useState<string>('');
  const [roomNumber, setRoomNumber] = useState('');
  const [monthlyRate, setMonthlyRate] = useState('');
  const [roomStatus, setRoomStatus] = useState<RoomStatus>('Vacant');
  const [roomDetails, setRoomDetails] = useState('');
  const [savingRoom, setSavingRoom] = useState(false);
  const [roomError, setRoomError] = useState('');
  const [deleteRoomTarget, setDeleteRoomTarget] = useState<BhRoom | null>(null);

  // Rent Charge & Payment Modals
  const [chargeModalOpen, setChargeModalOpen] = useState(false);
  const [chargeTenantId, setChargeTenantId] = useState('');
  const [chargeAmount, setChargeAmount] = useState('');
  const [chargeDueDate, setChargeDueDate] = useState(`${selectedMonth}-05`);
  const [chargeError, setChargeError] = useState('');

  const [payModalCharge, setPayModalCharge] = useState<BhRentCharge | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getCurrentDateStr());
  const [payMethod, setPayMethod] = useState(paymentMethods[0] || 'Cash');
  const [payRemarks, setPayRemarks] = useState('');
  const [payError, setPayError] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  const [historyCharge, setHistoryCharge] = useState<BhRentCharge | null>(null);

  // Build safe room -> tenants map (fix for "room tenants map is not a function")
  const roomTenantsMap = useMemo(() => {
    const map = new Map<number, BhTenant[]>();
    for (const t of tenants) {
      if (t.room_id != null && isCurrentOccupant(t)) {
        const list = map.get(t.room_id) ?? [];
        list.push(t);
        map.set(t.room_id, list);
      }
    }
    return map;
  }, [tenants]);

  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      if (selectedPropertyId != null && r.property_id !== selectedPropertyId) return false;
      if (statusFilter !== 'All' && r.status !== statusFilter) return false;
      return true;
    });
  }, [rooms, selectedPropertyId, statusFilter]);

  const filteredCharges = useMemo(() => {
    return charges.filter((c) => {
      if (selectedPropertyId != null && c.property_id !== selectedPropertyId) return false;
      if (selectedMonth && c.billing_month !== selectedMonth) return false;
      return true;
    });
  }, [charges, selectedPropertyId, selectedMonth]);

  const activeTenantsForProperty = useMemo(() => {
    return tenants.filter(
      (t) =>
        isCurrentOccupant(t) &&
        t.room_id != null &&
        (selectedPropertyId == null || t.property_id === selectedPropertyId)
    );
  }, [tenants, selectedPropertyId]);

  const openAddRoom = () => {
    setEditingRoom(null);
    setRoomPropId(
      String(selectedPropertyId ?? properties.find((p) => !p.is_archived)?.id ?? '')
    );
    setRoomNumber('');
    setMonthlyRate('');
    setRoomStatus('Vacant');
    setRoomDetails('');
    setRoomError('');
    setRoomModalOpen(true);
  };

  const openEditRoom = (r: BhRoom) => {
    setEditingRoom(r);
    setRoomPropId(String(r.property_id));
    setRoomNumber(r.room_number);
    setMonthlyRate(String(r.monthly_rate));
    setRoomStatus(r.status);
    setRoomDetails(r.details);
    setRoomError('');
    setRoomModalOpen(true);
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomPropId) {
      setRoomError('Please select a property first.');
      return;
    }
    if (!roomNumber.trim()) {
      setRoomError('Room number or name is required.');
      return;
    }
    setSavingRoom(true);
    setRoomError('');
    try {
      if (editingRoom) {
        await apiRequest(`/api/bh/rooms/${editingRoom.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            room_number: roomNumber.trim(),
            monthly_rate: Number(monthlyRate || 0),
            status: roomStatus,
            details: roomDetails.trim(),
          }),
        });
      } else {
        await apiRequest('/api/bh/rooms', {
          method: 'POST',
          body: JSON.stringify({
            property_id: Number(roomPropId),
            room_number: roomNumber.trim(),
            monthly_rate: Number(monthlyRate || 0),
            status: roomStatus,
            details: roomDetails.trim(),
          }),
        });
      }
      setRoomModalOpen(false);
      await onRefresh();
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Failed to save room.');
    } finally {
      setSavingRoom(false);
    }
  };

  const handleArchiveRoom = async (room: BhRoom) => {
    await apiRequest(`/api/bh/rooms/${room.id}`, {
      method: 'PUT',
      body: JSON.stringify({is_archived: room.is_archived ? 0 : 1}),
    });
    await onRefresh();
  };

  const handleDeleteRoom = async () => {
    if (!deleteRoomTarget) return;
    try {
      await apiRequest(`/api/bh/rooms/${deleteRoomTarget.id}`, {method: 'DELETE'});
      setDeleteRoomTarget(null);
      await onRefresh();
    } catch (err) {
      setDeleteRoomTarget(null);
      onNotice(err instanceof Error ? err.message : 'Cannot delete room.');
    }
  };

  const handleGenerateMonthlyCharges = async () => {
    const propId = selectedPropertyId ?? properties.find((p) => !p.is_archived)?.id;
    if (!propId) {
      onNotice('Select a property first to generate rent charges.');
      return;
    }
    try {
      const res = await apiRequest<{created: number}>('/api/bh/rent-charges', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'generate_property',
          property_id: propId,
          billing_month: selectedMonth,
          due_date: `${selectedMonth}-05`,
        }),
      });
      await onRefresh();
      onNotice(
        res.created > 0
          ? `Created ${res.created} monthly rent charge(s) for ${formatMonthYear(selectedMonth)}.`
          : `All active occupants already have rent charges for ${formatMonthYear(selectedMonth)}.`
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to generate charges.');
    }
  };

  const handleCreateSingleCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    const tenant = tenants.find((t) => t.id === Number(chargeTenantId));
    if (!tenant || !tenant.room_id) {
      setChargeError('Select an active tenant assigned to a room.');
      return;
    }
    setChargeError('');
    try {
      await apiRequest('/api/bh/rent-charges', {
        method: 'POST',
        body: JSON.stringify({
          property_id: tenant.property_id,
          room_id: tenant.room_id,
          tenant_id: tenant.id,
          billing_month: selectedMonth,
          amount_due: Number(chargeAmount || tenant.agreed_rent),
          due_date: chargeDueDate,
        }),
      });
      setChargeModalOpen(false);
      await onRefresh();
    } catch (err) {
      setChargeError(err instanceof Error ? err.message : 'Failed to add rent charge.');
    }
  };

  const openPayModal = (charge: BhRentCharge) => {
    setPayModalCharge(charge);
    setPayAmount(String(charge.remaining_balance));
    setPayDate(getCurrentDateStr());
    setPayMethod(paymentMethods[0] || 'Cash');
    setPayRemarks('');
    setPayError('');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalCharge) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError('Payment amount must be greater than zero.');
      return;
    }
    if (amt > payModalCharge.remaining_balance + 0.001) {
      setPayError(
        `Amount cannot exceed remaining balance (${formatPeso(payModalCharge.remaining_balance)}).`
      );
      return;
    }
    setSavingPay(true);
    setPayError('');
    try {
      const result = await submitWithOfflineSupport({
        endpoint: '/api/bh/rent-payments',
        offlineType: 'bh_rent_payment',
        label: `Rent Payment · ${payModalCharge.tenant_name} (Room ${payModalCharge.room_number})`,
        amount: amt,
        payload: {
          charge_id: payModalCharge.id,
          amount: amt,
          payment_date: payDate,
          payment_method: payMethod,
          remarks: payRemarks.trim(),
        },
      });
      setPayModalCharge(null);
      if (result.queuedOffline) {
        onNotice(
          'Saved offline to your device queue (Pending Sync). It will update the central ledger once online.'
        );
      } else {
        await onRefresh();
        onNotice('Rent payment recorded.');
      }
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setSavingPay(false);
    }
  };

  const chargePayments = useMemo(() => {
    if (!historyCharge) return [];
    return payments.filter((p) => p.charge_id === historyCharge.id);
  }, [historyCharge, payments]);

  return (
    <div className="space-y-5">
      {/* Sub-view Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[#EFE8DC] border border-[#E2D9CB] self-start">
          <button
            type="button"
            onClick={() => setSubView('rooms')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              subView === 'rooms'
                ? 'bg-[#FFFDF9] text-[#2E2620] shadow-xs'
                : 'text-[#6B5E52] hover:text-[#2E2620]'
            }`}
          >
            Rooms ({filteredRooms.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('rent')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              subView === 'rent'
                ? 'bg-[#FFFDF9] text-[#2E2620] shadow-xs'
                : 'text-[#6B5E52] hover:text-[#2E2620]'
            }`}
          >
            Monthly Rent Charges ({filteredCharges.length})
          </button>
        </div>

        {subView === 'rooms' ? (
          <button
            type="button"
            onClick={openAddRoom}
            disabled={properties.length === 0}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Room
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              aria-label="Rent billing month"
              value={selectedMonth}
              onChange={(e) => onChangeMonth(e.target.value)}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] bg-white text-sm"
            />
            <button
              type="button"
              onClick={handleGenerateMonthlyCharges}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold whitespace-nowrap"
            >
              Generate Month Bills
            </button>
            <button
              type="button"
              onClick={() => {
                setChargeTenantId(String(activeTenantsForProperty[0]?.id ?? ''));
                setChargeAmount(String(activeTenantsForProperty[0]?.agreed_rent ?? ''));
                setChargeDueDate(`${selectedMonth}-05`);
                setChargeError('');
                setChargeModalOpen(true);
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] bg-[#FFFDF9] hover:bg-[#EFE8DC] text-sm font-semibold whitespace-nowrap"
            >
              + Single Charge
            </button>
          </div>
        )}
      </div>

      {subView === 'rooms' ? (
        <>
          <div className="flex flex-wrap gap-1.5">
            {(['All', 'Vacant', 'Occupied', 'Maintenance'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-sm font-medium border transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-[#2E2620] text-white border-[#2E2620]'
                    : 'bg-[#FFFDF9] text-[#6B5E52] border-[#E2D9CB] hover:bg-[#EFE8DC]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {properties.length === 0 ? (
            <EmptyState
              icon={<DoorOpen className="w-6 h-6" />}
              title="Add a Property First"
              description="Before adding rooms, create your first boarding house property using the Manage Properties button above."
            />
          ) : filteredRooms.length === 0 ? (
            <EmptyState
              icon={<DoorOpen className="w-6 h-6" />}
              title="No rooms found"
              description="Add rooms manually for this boarding house to start assigning tenants and tracking rent."
              actionLabel="Add Room"
              onAction={openAddRoom}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredRooms.map((room) => {
                const occupants = roomTenantsMap.get(room.id) ?? [];
                const statusColor =
                  room.status === 'Occupied'
                    ? 'text-[#2E6F40] bg-[#E8F3EB]'
                    : room.status === 'Vacant'
                    ? 'text-[#4A3F36] bg-[#EFE8DC]'
                    : 'text-[#9A5B13] bg-[#FBF3E4]';

                return (
                  <div
                    key={room.id}
                    className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-lg font-bold text-[#2E2620]">
                            Room {room.room_number}
                          </h3>
                          <p className="text-sm font-semibold text-[#4D6B53] tabular-nums mt-0.5">
                            {formatPeso(room.monthly_rate)} / month
                          </p>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${statusColor}`}
                        >
                          {room.status}
                        </span>
                      </div>

                      {room.details && (
                        <p className="text-sm text-[#6B5E52] mt-2">{room.details}</p>
                      )}

                      <div className="mt-3 pt-3 border-t border-[#EFE8DC] text-sm">
                        <span className="text-xs font-semibold text-[#6B5E52] block mb-1">
                          Current Occupant(s)
                        </span>
                        {occupants.length === 0 ? (
                          <span className="text-[#8A7C6E]">No current occupant</span>
                        ) : (
                          <ul className="space-y-1">
                            {occupants.map((occ) => (
                              <li key={occ.id} className="font-medium text-[#2E2620]">
                                {occ.full_name}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1 pt-2 border-t border-[#EFE8DC]">
                      <button
                        type="button"
                        onClick={() => openEditRoom(room)}
                        aria-label={`Edit Room ${room.room_number}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC] hover:text-[#2E2620]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleArchiveRoom(room)}
                        aria-label={
                          room.is_archived
                            ? `Restore Room ${room.room_number}`
                            : `Archive Room ${room.room_number}`
                        }
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC] hover:text-[#2E2620]"
                      >
                        {room.is_archived ? (
                          <RotateCcw className="w-4 h-4" />
                        ) : (
                          <Archive className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteRoomTarget(room)}
                        aria-label={`Delete Room ${room.room_number}`}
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
        </>
      ) : (
        /* Monthly Rent Charges & Payments */
        <>
          {filteredCharges.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="w-6 h-6" />}
              title={`No rent charges for ${formatMonthYear(selectedMonth)}`}
              description="Generate monthly rent bills for all active room occupants or add a single charge."
              actionLabel="Generate Month Bills"
              onAction={handleGenerateMonthlyCharges}
            />
          ) : (
            <div className="space-y-3">
              {filteredCharges.map((charge) => {
                const badgeStyle =
                  charge.status === 'Paid'
                    ? 'bg-[#E8F3EB] text-[#2E6F40]'
                    : charge.status === 'Partial'
                    ? 'bg-[#FBF3E4] text-[#9A5B13]'
                    : 'bg-[#FDECEC] text-[#A63A3A]';
                return (
                  <div
                    key={charge.id}
                    className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-[#2E2620]">
                          Room {charge.room_number} · {charge.tenant_name}
                        </h3>
                        <span className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold ${badgeStyle}`}>
                          {charge.status}
                        </span>
                      </div>
                      <p className="text-sm text-[#6B5E52] tabular-nums">
                        Period: {formatMonthYear(charge.billing_month)} · Due{' '}
                        {formatReadableDate(charge.due_date)}
                      </p>
                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm pt-1 tabular-nums">
                        <span>
                          Due: <strong className="text-[#2E2620]">{formatPeso(charge.amount_due)}</strong>
                        </span>
                        <span>
                          Paid: <strong className="text-[#2E6F40]">{formatPeso(charge.amount_paid)}</strong>
                        </span>
                        <span>
                          Balance:{' '}
                          <strong
                            className={
                              charge.remaining_balance > 0 ? 'text-[#9A5B13]' : 'text-[#2E6F40]'
                            }
                          >
                            {formatPeso(charge.remaining_balance)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setHistoryCharge(charge)}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white hover:bg-[#EFE8DC] text-sm font-medium inline-flex items-center gap-1.5"
                      >
                        <History className="w-4 h-4" />
                        History
                      </button>
                      {charge.remaining_balance > 0 && (
                        <button
                          type="button"
                          onClick={() => openPayModal(charge)}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center gap-1.5"
                        >
                          <CreditCard className="w-4 h-4" />
                          Record Payment
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Room Form Modal */}
      <Modal
        open={roomModalOpen}
        onClose={() => setRoomModalOpen(false)}
        title={editingRoom ? `Edit Room ${editingRoom.room_number}` : 'Add Room'}
      >
        <form onSubmit={handleSaveRoom} className="space-y-4">
          {roomError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{roomError}</div>
          )}
          {!editingRoom && (
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Property *</label>
              <select
                value={roomPropId}
                onChange={(e) => setRoomPropId(e.target.value)}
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
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Room Number / Name *
              </label>
              <input
                type="text"
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                placeholder="e.g. 101 or Room A"
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Monthly Rate (₱) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={monthlyRate}
                onChange={(e) => setMonthlyRate(e.target.value)}
                placeholder="3500"
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Status</label>
            <select
              value={roomStatus}
              onChange={(e) => setRoomStatus(e.target.value as RoomStatus)}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            >
              <option value="Vacant">Vacant</option>
              <option value="Occupied">Occupied</option>
              <option value="Maintenance">Maintenance</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">
              Details / Notes
            </label>
            <input
              type="text"
              value={roomDetails}
              onChange={(e) => setRoomDetails(e.target.value)}
              placeholder="e.g. 2nd floor, with own CR"
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRoomModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingRoom}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold disabled:opacity-60"
            >
              {savingRoom ? 'Saving...' : 'Save Room'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Single Rent Charge Modal */}
      <Modal
        open={chargeModalOpen}
        onClose={() => setChargeModalOpen(false)}
        title="Add Monthly Rent Charge"
      >
        <form onSubmit={handleCreateSingleCharge} className="space-y-4">
          {chargeError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{chargeError}</div>
          )}
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Tenant *</label>
            <select
              value={chargeTenantId}
              onChange={(e) => {
                setChargeTenantId(e.target.value);
                const t = tenants.find((x) => x.id === Number(e.target.value));
                if (t) setChargeAmount(String(t.agreed_rent));
              }}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            >
              <option value="">Select active occupant...</option>
              {activeTenantsForProperty.map((t) => (
                <option key={t.id} value={t.id}>
                  Room {t.room_number} — {t.full_name} ({formatPeso(t.agreed_rent)})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Amount Due (₱) *
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={chargeAmount}
                onChange={(e) => setChargeAmount(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Due Date *</label>
              <input
                type="date"
                value={chargeDueDate}
                onChange={(e) => setChargeDueDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setChargeModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold"
            >
              Create Charge
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Rent Payment Modal */}
      <Modal
        open={!!payModalCharge}
        onClose={() => setPayModalCharge(null)}
        title="Record Rent Payment"
        subtitle={
          payModalCharge
            ? `Room ${payModalCharge.room_number} · ${payModalCharge.tenant_name} (${formatMonthYear(
                payModalCharge.billing_month
              )})`
            : undefined
        }
      >
        {payModalCharge && (
          <form onSubmit={handleRecordPayment} className="space-y-4">
            {payError && (
              <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{payError}</div>
            )}
            <div className="p-3.5 rounded-xl bg-[#F7F3EC] border border-[#E2D9CB] text-sm flex justify-between tabular-nums">
              <span>Remaining Balance</span>
              <strong className="text-[#9A5B13]">
                {formatPeso(payModalCharge.remaining_balance)}
              </strong>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                  Amount Received (₱) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={payModalCharge.remaining_balance}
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
                {paymentMethods.map((m) => (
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
                placeholder="Optional note or reference no."
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayModalCharge(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPay}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold disabled:opacity-60"
              >
                {savingPay ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Charge Payment Allocation History Modal */}
      <Modal
        open={!!historyCharge}
        onClose={() => setHistoryCharge(null)}
        title="Payment Allocation History"
        subtitle={
          historyCharge
            ? `Room ${historyCharge.room_number} · ${historyCharge.tenant_name} (${formatMonthYear(
                historyCharge.billing_month
              )})`
            : undefined
        }
      >
        {historyCharge && (
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-[#F7F3EC] border border-[#E2D9CB] text-sm space-y-1 tabular-nums">
              <div className="flex justify-between">
                <span>Amount Due</span>
                <strong>{formatPeso(historyCharge.amount_due)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Total Paid</span>
                <strong className="text-[#2E6F40]">{formatPeso(historyCharge.amount_paid)}</strong>
              </div>
              <div className="flex justify-between">
                <span>Remaining Balance</span>
                <strong className="text-[#9A5B13]">
                  {formatPeso(historyCharge.remaining_balance)}
                </strong>
              </div>
            </div>
            {chargePayments.length === 0 ? (
              <p className="text-sm text-[#6B5E52] text-center py-4">
                No payments recorded against this charge yet.
              </p>
            ) : (
              <div className="divide-y divide-[#EFE8DC] border border-[#E2D9CB] rounded-xl bg-white">
                {chargePayments.map((p) => (
                  <div key={p.id} className="p-3.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#2E2620]">
                        {formatReadableDate(p.payment_date)}
                      </p>
                      <p className="text-xs text-[#6B5E52]">
                        {p.payment_method}
                        {p.remarks ? ` · ${p.remarks}` : ''}
                      </p>
                    </div>
                    <span className="text-base font-bold text-[#2E6F40] tabular-nums">
                      {formatPeso(p.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteRoomTarget}
        onClose={() => setDeleteRoomTarget(null)}
        onConfirm={handleDeleteRoom}
        title="Delete Room"
        message={`Are you sure you want to delete Room ${deleteRoomTarget?.room_number}? Rooms with tenant or billing history cannot be deleted and should be archived instead.`}
        confirmLabel="Delete Room"
        destructive
      />
    </div>
  );
};
