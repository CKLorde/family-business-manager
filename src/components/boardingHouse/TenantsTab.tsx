import React, {useMemo, useState} from 'react';
import {Archive, Edit3, History, Plus, RotateCcw, Trash2, Users} from 'lucide-react';
import type {
  BhOccupancyHistory,
  BhProperty,
  BhRentPayment,
  BhRoom,
  BhTenant,
} from '../../types/business';
import {apiRequest} from '../../lib/api';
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

interface TenantsTabProps {
  properties: BhProperty[];
  selectedPropertyId: number | null;
  rooms: BhRoom[];
  tenants: BhTenant[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
}

export const TenantsTab: React.FC<TenantsTabProps> = ({
  properties,
  selectedPropertyId,
  rooms,
  tenants,
  onRefresh,
  onNotice,
}) => {
  const [filterMode, setFilterMode] = useState<'current' | 'past' | 'all'>('current');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BhTenant | null>(null);

  const [fullName, setFullName] = useState('');
  const [contact, setContact] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [agreedRent, setAgreedRent] = useState('');
  const [moveInDate, setMoveInDate] = useState(getCurrentDateStr());
  const [moveOutDate, setMoveOutDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<BhTenant | null>(null);
  const [historyTarget, setHistoryTarget] = useState<BhTenant | null>(null);
  const [historyData, setHistoryData] = useState<{
    history: BhOccupancyHistory[];
    payments: BhRentPayment[];
  }>({history: [], payments: []});
  const [loadingHistory, setLoadingHistory] = useState(false);

  const filteredTenants = useMemo(() => {
    return tenants.filter((t) => {
      if (selectedPropertyId != null && t.property_id !== selectedPropertyId) return false;
      const current = isCurrentOccupant(t);
      if (filterMode === 'current') return current;
      if (filterMode === 'past') return !current;
      return true;
    });
  }, [tenants, selectedPropertyId, filterMode]);

  const roomsForSelectedFormProperty = useMemo(() => {
    const pid = Number(propertyId);
    if (!pid) return [];
    return rooms.filter((r) => r.property_id === pid && !r.is_archived);
  }, [rooms, propertyId]);

  const openAdd = () => {
    setEditing(null);
    const defaultProp = selectedPropertyId ?? properties.find((p) => !p.is_archived)?.id ?? '';
    setFullName('');
    setContact('');
    setPropertyId(String(defaultProp));
    setRoomId('');
    setAgreedRent('');
    setMoveInDate(getCurrentDateStr());
    setMoveOutDate('');
    setRemarks('');
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (t: BhTenant) => {
    setEditing(t);
    setFullName(t.full_name);
    setContact(t.contact);
    setPropertyId(String(t.property_id));
    setRoomId(t.room_id ? String(t.room_id) : '');
    setAgreedRent(String(t.agreed_rent));
    setMoveInDate(t.move_in_date);
    setMoveOutDate(t.move_out_date || '');
    setRemarks(t.remarks);
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setFormError('Tenant name is required.');
      return;
    }
    if (!propertyId) {
      setFormError('Assigned property is required.');
      return;
    }
    if (!moveInDate) {
      setFormError('Move-in date is required.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const payload = {
        full_name: fullName.trim(),
        contact: contact.trim(),
        property_id: Number(propertyId),
        room_id: roomId ? Number(roomId) : null,
        agreed_rent: Number(agreedRent || 0),
        move_in_date: moveInDate,
        move_out_date: moveOutDate.trim() ? moveOutDate.trim() : null,
        remarks: remarks.trim(),
      };
      if (editing) {
        await apiRequest(`/api/bh/tenants/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/bh/tenants', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save tenant.');
    } finally {
      setSaving(false);
    }
  };

  const handleViewHistory = async (t: BhTenant) => {
    setHistoryTarget(t);
    setLoadingHistory(true);
    try {
      const data = await apiRequest<{
        history: BhOccupancyHistory[];
        payments: BhRentPayment[];
      }>(`/api/bh/tenants/${t.id}/history`);
      setHistoryData(data);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to load tenant history.');
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleToggleArchive = async (t: BhTenant) => {
    await apiRequest(`/api/bh/tenants/${t.id}`, {
      method: 'PUT',
      body: JSON.stringify({is_archived: t.is_archived ? 0 : 1}),
    });
    await onRefresh();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/bh/tenants/${deleteTarget.id}`, {method: 'DELETE'});
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setDeleteTarget(null);
      onNotice(err instanceof Error ? err.message : 'Cannot delete tenant.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[#EFE8DC] border border-[#E2D9CB] self-start">
          {(
            [
              ['current', 'Current Occupants'],
              ['past', 'Moved Out / Past'],
              ['all', 'All'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterMode(key)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                filterMode === key
                  ? 'bg-[#FFFDF9] text-[#2E2620] shadow-xs'
                  : 'text-[#6B5E52] hover:text-[#2E2620]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openAdd}
          disabled={properties.length === 0}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Tenant
        </button>
      </div>

      {filteredTenants.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          title="No tenants in this view"
          description="Add a tenant with a required move-in date. Tenants without a move-out date are counted as current occupants."
          actionLabel={properties.length > 0 ? 'Add Tenant' : undefined}
          onAction={properties.length > 0 ? openAdd : undefined}
        />
      ) : (
        <div className="space-y-3">
          {filteredTenants.map((t) => {
            const current = isCurrentOccupant(t);
            return (
              <div
                key={t.id}
                className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-[#2E2620]">{t.full_name}</h3>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold ${
                        current
                          ? 'bg-[#E8F3EB] text-[#2E6F40]'
                          : 'bg-[#EFE8DC] text-[#6B5E52]'
                      }`}
                    >
                      {current ? 'Current Occupant' : 'Moved Out'}
                    </span>
                  </div>
                  <p className="text-sm text-[#6B5E52]">
                    {t.property_name}
                    {t.room_number ? ` · Room ${t.room_number}` : ' · No room assigned'}
                    {t.contact ? ` · ${t.contact}` : ''}
                  </p>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-[#4A3F36] pt-0.5 tabular-nums">
                    <span>
                      Rent: <strong>{formatPeso(t.agreed_rent)}</strong>
                    </span>
                    <span>Move-in: {formatReadableDate(t.move_in_date)}</span>
                    {t.move_out_date && (
                      <span>Move-out: {formatReadableDate(t.move_out_date)}</span>
                    )}
                  </div>
                  {t.remarks && (
                    <p className="text-xs text-[#8A7C6E] pt-0.5">{t.remarks}</p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleViewHistory(t)}
                    aria-label={`View history for ${t.full_name}`}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] bg-white hover:bg-[#EFE8DC] text-sm font-medium inline-flex items-center gap-1.5"
                  >
                    <History className="w-4 h-4" />
                    History
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(t)}
                    aria-label={`Edit ${t.full_name}`}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC] hover:text-[#2E2620]"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleArchive(t)}
                    aria-label={t.is_archived ? `Restore ${t.full_name}` : `Archive ${t.full_name}`}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC] hover:text-[#2E2620]"
                  >
                    {t.is_archived ? (
                      <RotateCcw className="w-4 h-4" />
                    ) : (
                      <Archive className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(t)}
                    aria-label={`Delete ${t.full_name}`}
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

      {/* Add / Edit Tenant Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Update ${editing.full_name}` : 'Add Tenant'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{formError}</div>
          )}
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">
              Tenant Name *
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name"
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">
              Contact Details
            </label>
            <input
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Phone number or emergency contact"
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Assigned Property *
              </label>
              <select
                value={propertyId}
                onChange={(e) => {
                  setPropertyId(e.target.value);
                  setRoomId('');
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
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Assigned Room
              </label>
              <select
                value={roomId}
                onChange={(e) => {
                  setRoomId(e.target.value);
                  const rm = roomsForSelectedFormProperty.find(
                    (r) => r.id === Number(e.target.value)
                  );
                  if (rm && !agreedRent) setAgreedRent(String(rm.monthly_rate));
                }}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                <option value="">Unassigned</option>
                {roomsForSelectedFormProperty.map((r) => (
                  <option key={r.id} value={r.id}>
                    Room {r.room_number} ({formatPeso(r.monthly_rate)})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Agreed Rent (₱)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={agreedRent}
                onChange={(e) => setAgreedRent(e.target.value)}
                placeholder="3500"
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Move-in Date *
              </label>
              <input
                type="date"
                required
                value={moveInDate}
                onChange={(e) => setMoveInDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Move-out Date (Optional)
              </label>
              <input
                type="date"
                value={moveOutDate}
                onChange={(e) => setMoveOutDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Remarks</label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional notes (e.g. deposit paid, bedspacer)"
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Tenant'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Tenant Occupancy & Payment History Modal */}
      <Modal
        open={!!historyTarget}
        onClose={() => setHistoryTarget(null)}
        title={historyTarget ? `${historyTarget.full_name} — Profile & History` : 'Tenant History'}
        maxWidthClass="max-w-xl"
      >
        {historyTarget && (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-[#F7F3EC] border border-[#E2D9CB] text-sm space-y-1">
              <p>
                <strong>Contact:</strong> {historyTarget.contact || '—'}
              </p>
              <p>
                <strong>Current Move-in Date:</strong>{' '}
                {formatReadableDate(historyTarget.move_in_date)}
              </p>
              {historyTarget.move_out_date && (
                <p>
                  <strong>Move-out Date:</strong>{' '}
                  {formatReadableDate(historyTarget.move_out_date)}
                </p>
              )}
              {historyTarget.remarks && (
                <p>
                  <strong>Remarks:</strong> {historyTarget.remarks}
                </p>
              )}
            </div>

            <div>
              <h3 className="text-sm font-bold text-[#2E2620] mb-2">Occupancy History</h3>
              {loadingHistory ? (
                <p className="text-sm text-[#6B5E52]">Loading...</p>
              ) : historyData.history.length === 0 ? (
                <p className="text-sm text-[#6B5E52]">No occupancy records.</p>
              ) : (
                <div className="divide-y divide-[#EFE8DC] border border-[#E2D9CB] rounded-xl bg-white">
                  {historyData.history.map((h) => (
                    <div key={h.id} className="p-3.5 text-sm">
                      <p className="font-semibold text-[#2E2620]">
                        {h.property_name} {h.room_number ? `· Room ${h.room_number}` : ''}
                      </p>
                      <p className="text-xs text-[#6B5E52] mt-0.5 tabular-nums">
                        {formatReadableDate(h.move_in_date)} to{' '}
                        {h.move_out_date ? formatReadableDate(h.move_out_date) : 'Present'} ·{' '}
                        {formatPeso(h.agreed_rent)}/mo
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-sm font-bold text-[#2E2620] mb-2">Rent Payment History</h3>
              {loadingHistory ? (
                <p className="text-sm text-[#6B5E52]">Loading...</p>
              ) : historyData.payments.length === 0 ? (
                <p className="text-sm text-[#6B5E52]">No rent payments recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#EFE8DC] border border-[#E2D9CB] rounded-xl bg-white">
                  {historyData.payments.map((p) => (
                    <div key={p.id} className="p-3.5 flex items-center justify-between gap-3 text-sm">
                      <div>
                        <p className="font-semibold text-[#2E2620]">
                          {formatMonthYear(p.billing_month)} · Room {p.room_number}
                        </p>
                        <p className="text-xs text-[#6B5E52]">
                          Paid {formatReadableDate(p.payment_date)} via {p.payment_method}
                        </p>
                      </div>
                      <span className="font-bold text-[#2E6F40] tabular-nums">
                        {formatPeso(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Tenant"
        message={`Are you sure you want to delete "${deleteTarget?.full_name}"? Tenants with rent charges or payment records cannot be deleted and should be archived or given a move-out date instead.`}
        confirmLabel="Delete Tenant"
        destructive
      />
    </div>
  );
};
