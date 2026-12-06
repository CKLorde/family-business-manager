import React, {useState} from 'react';
import {Archive, Building2, Edit3, Plus, RotateCcw, Trash2} from 'lucide-react';
import type {BhProperty} from '../../types/business';
import {apiRequest} from '../../lib/api';
import {Modal} from '../ui/Modal';
import {ConfirmDialog} from '../ui/ConfirmDialog';

interface PropertyManagerModalProps {
  open: boolean;
  onClose: () => void;
  properties: BhProperty[];
  onRefresh: () => Promise<void>;
}

export const PropertyManagerModal: React.FC<PropertyManagerModalProps> = ({
  open,
  onClose,
  properties,
  onRefresh,
}) => {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<BhProperty | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setAddress('');
    setNotes('');
    setShowForm(false);
    setError('');
  };

  const startEdit = (prop: BhProperty) => {
    setEditingId(prop.id);
    setName(prop.name);
    setAddress(prop.address);
    setNotes(prop.notes);
    setShowForm(true);
    setError('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Property name is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (editingId) {
        await apiRequest(`/api/bh/properties/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({name, address, notes}),
        });
      } else {
        await apiRequest('/api/bh/properties', {
          method: 'POST',
          body: JSON.stringify({name, address, notes}),
        });
      }
      await onRefresh();
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save property.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async (prop: BhProperty) => {
    setError('');
    try {
      await apiRequest(`/api/bh/properties/${prop.id}`, {
        method: 'PUT',
        body: JSON.stringify({is_archived: prop.is_archived ? 0 : 1}),
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update property.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    try {
      await apiRequest(`/api/bh/properties/${deleteTarget.id}`, {method: 'DELETE'});
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setDeleteTarget(null);
      setError(err instanceof Error ? err.message : 'Cannot delete property.');
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={() => {
          resetForm();
          onClose();
        }}
        title="Boarding House Properties"
        subtitle="Add or update your existing and under-construction properties."
        maxWidthClass="max-w-xl"
      >
        {error && (
          <div className="p-3 rounded-xl bg-[#FDECEC] border border-[#F5C6C6] text-sm text-[#A63A3A]">
            {error}
          </div>
        )}

        {!showForm ? (
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold inline-flex items-center justify-center gap-2"
          >
            <Plus className="w-5 h-5" />
            Add Property
          </button>
        ) : (
          <form
            onSubmit={handleSave}
            className="p-4 rounded-2xl bg-[#F7F3EC] border border-[#E2D9CB] space-y-3"
          >
            <h3 className="text-base font-bold text-[#2E2620]">
              {editingId ? 'Edit Property' : 'New Boarding House Property'}
            </h3>
            <div>
              <label className="block text-sm font-medium text-[#2E2620] mb-1">
                Property Name *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Main Boarding House (15 Rooms)"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[#2E2620] mb-1">
                Address / Location
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, Barangay, City"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[#2E2620] mb-1">
                Notes
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Under construction, 15 rooms active"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetForm}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] bg-white text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Property'}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2.5">
          {properties.length === 0 ? (
            <p className="text-sm text-[#6B5E52] text-center py-6">
              No properties added yet. Tap &quot;Add Property&quot; to add your first boarding house.
            </p>
          ) : (
            properties.map((prop) => (
              <div
                key={prop.id}
                className={`p-4 rounded-2xl border flex items-start justify-between gap-3 ${
                  prop.is_archived
                    ? 'bg-[#F4EFE6] border-[#E2D9CB] opacity-75'
                    : 'bg-white border-[#E2D9CB]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#4D6B53] shrink-0" />
                    <p className="text-base font-semibold text-[#2E2620] truncate">
                      {prop.name}
                    </p>
                    {prop.is_archived ? (
                      <span className="text-xs font-medium text-[#6B5E52]">· Archived</span>
                    ) : null}
                  </div>
                  {prop.address && (
                    <p className="text-sm text-[#6B5E52] mt-0.5">{prop.address}</p>
                  )}
                  {prop.notes && (
                    <p className="text-xs text-[#8A7C6E] mt-0.5">{prop.notes}</p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(prop)}
                    aria-label={`Edit ${prop.name}`}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC] hover:text-[#2E2620]"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleArchive(prop)}
                    aria-label={prop.is_archived ? `Restore ${prop.name}` : `Archive ${prop.name}`}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC] hover:text-[#2E2620]"
                  >
                    {prop.is_archived ? (
                      <RotateCcw className="w-4 h-4" />
                    ) : (
                      <Archive className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(prop)}
                    aria-label={`Delete ${prop.name}`}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#FDECEC] hover:text-[#A63A3A]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Property"
        message={`Are you sure you want to delete "${deleteTarget?.name}"? Properties with existing rooms or tenants cannot be deleted and should be archived instead.`}
        confirmLabel="Delete Property"
        destructive
      />
    </>
  );
};
