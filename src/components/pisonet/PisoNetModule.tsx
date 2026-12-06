import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Archive,
  Coins,
  Edit3,
  LayoutDashboard,
  Monitor,
  Plus,
  Receipt,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  PisonetBranch,
  PisonetCollection,
  PisonetExpense,
} from '../../types/business';
import {apiRequest, submitWithOfflineSupport} from '../../lib/api';
import {useLiveSync} from '../../hooks/useLiveSync';
import {
  formatMonthYear,
  formatPeso,
  formatReadableDate,
  getCurrentDateStr,
  getCurrentMonthStr,
  hasDuplicatePisonetCollection,
  roundCurrency,
} from '../../lib/businessLogic';
import {ModuleShell, type ModuleTab} from '../ModuleShell';
import {Modal} from '../ui/Modal';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import {EmptyState} from '../ui/EmptyState';

interface PisoNetModuleProps {
  settings: AppSettings;
  onBack: () => void;
  onOpenSettings: () => void;
  isOnline: boolean;
  pendingOfflineCount: number;
  onOpenOfflineQueue: () => void;
}

const PISONET_TABS: ModuleTab[] = [
  {id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" />},
  {id: 'collections', label: 'Collections', icon: <Coins className="w-5 h-5" />},
  {id: 'expenses', label: 'Expenses', icon: <Receipt className="w-5 h-5" />},
];

const PISONET_EXPENSE_CATEGORIES = [
  'Electricity',
  'Internet / ISP',
  'Repairs & Parts',
  'Maintenance',
  'Supplies',
  'Miscellaneous',
];

export const PisoNetModule: React.FC<PisoNetModuleProps> = ({
  settings,
  onBack,
  onOpenSettings,
  isOnline,
  pendingOfflineCount,
  onOpenOfflineQueue,
}) => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthStr());

  const [branches, setBranches] = useState<PisonetBranch[]>([]);
  const [collections, setCollections] = useState<PisonetCollection[]>([]);
  const [expenses, setExpenses] = useState<PisonetExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Branch Modal
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<PisonetBranch | null>(null);
  const [branchName, setBranchName] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchUnits, setBranchUnits] = useState('');
  const [branchNotes, setBranchNotes] = useState('');
  const [branchError, setBranchError] = useState('');
  const [deleteBranchTarget, setDeleteBranchTarget] = useState<PisonetBranch | null>(null);

  // Monthly Collection Modal
  const [colModalOpen, setColModalOpen] = useState(false);
  const [editingCol, setEditingCol] = useState<PisonetCollection | null>(null);
  const [colBranchId, setColBranchId] = useState('');
  const [colMonth, setColMonth] = useState(getCurrentMonthStr());
  const [colUnits, setColUnits] = useState('');
  const [colAmount, setColAmount] = useState('');
  const [colDate, setColDate] = useState(getCurrentDateStr());
  const [colRemarks, setColRemarks] = useState('');
  const [colError, setColError] = useState('');
  const [savingCol, setSavingCol] = useState(false);
  const [deleteColTarget, setDeleteColTarget] = useState<PisonetCollection | null>(null);

  // Piso Net Expense Modal (completely independent from Boarding House)
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [editingExp, setEditingExp] = useState<PisonetExpense | null>(null);
  const [expBranchId, setExpBranchId] = useState('');
  const [expCategory, setExpCategory] = useState(PISONET_EXPENSE_CATEGORIES[0]);
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(getCurrentDateStr());
  const [expMethod, setExpMethod] = useState(settings.payment_methods[0] || 'Cash');
  const [expRemarks, setExpRemarks] = useState('');
  const [expError, setExpError] = useState('');
  const [savingExp, setSavingExp] = useState(false);
  const [deleteExpTarget, setDeleteExpTarget] = useState<PisonetExpense | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [br, cols, exps] = await Promise.all([
        apiRequest<PisonetBranch[]>('/api/pisonet/branches?includeArchived=1'),
        apiRequest<PisonetCollection[]>('/api/pisonet/collections'),
        apiRequest<PisonetExpense[]>('/api/pisonet/expenses'),
      ]);
      setBranches(br);
      setCollections(cols);
      setExpenses(exps);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to load Piso Net records.');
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

  useLiveSync('pisonet', loadData);

  const activeBranches = useMemo(
    () => branches.filter((b) => !b.is_archived),
    [branches]
  );

  const filteredBranches = useMemo(
    () =>
      activeBranches.filter(
        (b) => selectedBranchId == null || b.id === selectedBranchId
      ),
    [activeBranches, selectedBranchId]
  );

  const filteredCollections = useMemo(
    () =>
      collections.filter(
        (c) => selectedBranchId == null || c.branch_id === selectedBranchId
      ),
    [collections, selectedBranchId]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter(
        (e) =>
          selectedBranchId == null ||
          e.branch_id === selectedBranchId ||
          e.branch_id === null
      ),
    [expenses, selectedBranchId]
  );

  const totalUnits = filteredBranches.reduce((acc, b) => acc + Number(b.operating_units || 0), 0);
  const monthCollectionsTotal = roundCurrency(
    filteredCollections
      .filter((c) => c.billing_month === selectedMonth)
      .reduce((acc, c) => acc + Number(c.amount_collected || 0), 0)
  );
  const monthExpensesTotal = roundCurrency(
    filteredExpenses
      .filter((e) => e.expense_date.startsWith(selectedMonth))
      .reduce((acc, e) => acc + Number(e.amount || 0), 0)
  );

  // Branch handlers
  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchName.trim()) {
      setBranchError('Branch name is required.');
      return;
    }
    setBranchError('');
    try {
      const payload = {
        name: branchName.trim(),
        address: branchAddress.trim(),
        operating_units: Number(branchUnits || 0),
        notes: branchNotes.trim(),
      };
      if (editingBranch) {
        await apiRequest(`/api/pisonet/branches/${editingBranch.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/pisonet/branches', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setEditingBranch(null);
      setBranchName('');
      setBranchAddress('');
      setBranchUnits('');
      setBranchNotes('');
      await loadData();
    } catch (err) {
      setBranchError(err instanceof Error ? err.message : 'Failed to save branch.');
    }
  };

  // Collection handlers
  const openAddCollection = () => {
    const firstBranch =
      activeBranches.find((b) => b.id === selectedBranchId) ?? activeBranches[0];
    setEditingCol(null);
    setColBranchId(firstBranch ? String(firstBranch.id) : '');
    setColMonth(selectedMonth);
    setColUnits(firstBranch ? String(firstBranch.operating_units) : '0');
    setColAmount('');
    setColDate(getCurrentDateStr());
    setColRemarks('');
    setColError('');
    setColModalOpen(true);
  };

  const openEditCollection = (c: PisonetCollection) => {
    setEditingCol(c);
    setColBranchId(String(c.branch_id));
    setColMonth(c.billing_month);
    setColUnits(String(c.operating_units));
    setColAmount(String(c.amount_collected));
    setColDate(c.collection_date);
    setColRemarks(c.remarks);
    setColError('');
    setColModalOpen(true);
  };

  const handleSaveCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colBranchId) {
      setColError('Branch is required.');
      return;
    }
    if (!editingCol && hasDuplicatePisonetCollection(collections, Number(colBranchId), colMonth)) {
      setColError(
        `A monthly collection for ${formatMonthYear(
          colMonth
        )} already exists for this branch. Edit the existing record instead.`
      );
      return;
    }
    const amt = Number(colAmount);
    if (!Number.isFinite(amt) || amt < 0) {
      setColError('Total amount collected cannot be negative.');
      return;
    }
    setSavingCol(true);
    setColError('');
    try {
      if (editingCol) {
        await apiRequest(`/api/pisonet/collections/${editingCol.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            operating_units: Number(colUnits || 0),
            amount_collected: amt,
            collection_date: colDate,
            remarks: colRemarks.trim(),
          }),
        });
        setColModalOpen(false);
        await loadData();
      } else {
        const brName = activeBranches.find((b) => b.id === Number(colBranchId))?.name || 'Branch';
        const res = await submitWithOfflineSupport({
          endpoint: '/api/pisonet/collections',
          offlineType: 'pisonet_collection',
          label: `Piso Net Collection · ${brName} (${formatMonthYear(colMonth)})`,
          amount: amt,
          payload: {
            branch_id: Number(colBranchId),
            billing_month: colMonth,
            operating_units: Number(colUnits || 0),
            amount_collected: amt,
            collection_date: colDate,
            remarks: colRemarks.trim(),
          },
        });
        setColModalOpen(false);
        if (res.queuedOffline) {
          setNotice('Collection saved offline (Pending Sync). It will sync when online.');
        } else {
          await loadData();
        }
      }
    } catch (err) {
      setColError(err instanceof Error ? err.message : 'Failed to save monthly collection.');
    } finally {
      setSavingCol(false);
    }
  };

  // Expense handlers (separate from Boarding House!)
  const openAddExpense = () => {
    setEditingExp(null);
    setExpBranchId(selectedBranchId ? String(selectedBranchId) : '');
    setExpCategory(PISONET_EXPENSE_CATEGORIES[0]);
    setExpDesc('');
    setExpAmount('');
    setExpDate(getCurrentDateStr());
    setExpMethod(settings.payment_methods[0] || 'Cash');
    setExpRemarks('');
    setExpError('');
    setExpModalOpen(true);
  };

  const openEditExpense = (exp: PisonetExpense) => {
    setEditingExp(exp);
    setExpBranchId(exp.branch_id ? String(exp.branch_id) : '');
    setExpCategory(exp.category);
    setExpDesc(exp.description);
    setExpAmount(String(exp.amount));
    setExpDate(exp.expense_date);
    setExpMethod(exp.payment_method || 'Cash');
    setExpRemarks(exp.remarks);
    setExpError('');
    setExpModalOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expDesc.trim()) {
      setExpError('Description is required.');
      return;
    }
    const amt = Number(expAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setExpError('Amount must be greater than zero.');
      return;
    }
    setSavingExp(true);
    setExpError('');
    try {
      const payload = {
        branch_id: expBranchId ? Number(expBranchId) : null,
        category: expCategory,
        description: expDesc.trim(),
        amount: amt,
        expense_date: expDate,
        payment_method: expMethod,
        remarks: expRemarks.trim(),
      };
      if (editingExp) {
        await apiRequest(`/api/pisonet/expenses/${editingExp.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setExpModalOpen(false);
        await loadData();
      } else {
        const res = await submitWithOfflineSupport({
          endpoint: '/api/pisonet/expenses',
          offlineType: 'pisonet_expense',
          label: `Piso Net Expense · ${expDesc.trim()}`,
          amount: amt,
          payload,
        });
        setExpModalOpen(false);
        if (res.queuedOffline) {
          setNotice('Piso Net expense saved offline (Pending Sync).');
        } else {
          await loadData();
        }
      }
    } catch (err) {
      setExpError(err instanceof Error ? err.message : 'Failed to save expense.');
    } finally {
      setSavingExp(false);
    }
  };

  return (
    <ModuleShell
      appTitle={settings.app_title}
      moduleName="Piso Net"
      tabs={PISONET_TABS}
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

      {/* Branch & Month Filter Bar */}
      <div className="mb-6 bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
          <div>
            <label
              htmlFor="pisonet-branch-filter"
              className="block text-xs font-semibold text-[#6B5E52] mb-1"
            >
              Branch / Location
            </label>
            <select
              id="pisonet-branch-filter"
              value={selectedBranchId ?? ''}
              onChange={(e) =>
                setSelectedBranchId(e.target.value ? Number(e.target.value) : null)
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base font-medium"
            >
              <option value="">All Branches ({activeBranches.length})</option>
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.operating_units} units)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="pisonet-month-filter"
              className="block text-xs font-semibold text-[#6B5E52] mb-1"
            >
              Summary Month
            </label>
            <input
              id="pisonet-month-filter"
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
            setEditingBranch(null);
            setBranchName('');
            setBranchAddress('');
            setBranchUnits('');
            setBranchNotes('');
            setBranchError('');
            setBranchModalOpen(true);
          }}
          className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] bg-[#F7F3EC] hover:bg-[#EFE8DC] text-sm font-semibold text-[#2E2620] inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 text-[#4D6B53]" />
          Manage Branches
        </button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-[#6B5E52]">Loading Piso Net records...</div>
      ) : activeTab === 'dashboard' ? (
        <div className="space-y-6">
          {activeBranches.length === 0 && (
            <EmptyState
              icon={<Monitor className="w-6 h-6" />}
              title="Add Your First Piso Net Branch"
              description="Add your Piso Net shop locations and specify how many operating computer units each branch has."
              actionLabel="Add Branch"
              onAction={() => setBranchModalOpen(true)}
            />
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5">
              <p className="text-sm font-medium text-[#6B5E52]">Active Branches</p>
              <p className="text-3xl font-bold text-[#2E2620] tabular-nums mt-2">
                {filteredBranches.length}
              </p>
            </div>
            <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5">
              <p className="text-sm font-medium text-[#6B5E52]">Operating Units</p>
              <p className="text-3xl font-bold text-[#2E2620] tabular-nums mt-2">{totalUnits}</p>
            </div>
            <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5">
              <p className="text-sm font-medium text-[#6B5E52]">
                Collections ({formatMonthYear(selectedMonth)})
              </p>
              <p className="text-2xl sm:text-3xl font-bold text-[#2E6F40] tabular-nums mt-2">
                {formatPeso(monthCollectionsTotal)}
              </p>
            </div>
            <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5">
              <p className="text-sm font-medium text-[#6B5E52]">
                Expenses ({formatMonthYear(selectedMonth)})
              </p>
              <p className="text-2xl sm:text-3xl font-bold text-[#6E5338] tabular-nums mt-2">
                {formatPeso(monthExpensesTotal)}
              </p>
            </div>
          </div>

          {activeBranches.length > 0 && (
            <section className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5 space-y-3">
              <h2 className="text-base font-bold text-[#2E2620]">Branches &amp; Computer Units</h2>
              <div className="divide-y divide-[#EFE8DC]">
                {activeBranches.map((br) => (
                  <div key={br.id} className="py-3 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-semibold text-[#2E2620]">{br.name}</p>
                      {br.address && <p className="text-xs text-[#6B5E52]">{br.address}</p>}
                    </div>
                    <span className="font-semibold text-[#4D6B53] tabular-nums">
                      {br.operating_units} units
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : activeTab === 'collections' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openAddCollection}
              disabled={activeBranches.length === 0}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              Record Monthly Collection
            </button>
          </div>

          {filteredCollections.length === 0 ? (
            <EmptyState
              icon={<Coins className="w-6 h-6" />}
              title="No monthly collections recorded"
              description="Record the total monthly collection for each branch along with the number of operating units."
              actionLabel={activeBranches.length > 0 ? 'Record Monthly Collection' : undefined}
              onAction={activeBranches.length > 0 ? openAddCollection : undefined}
            />
          ) : (
            <div className="space-y-3">
              {filteredCollections.map((col) => (
                <div
                  key={col.id}
                  className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-[#2E2620]">
                      {col.branch_name} · {formatMonthYear(col.billing_month)}
                    </h3>
                    <p className="text-sm text-[#6B5E52] tabular-nums">
                      {col.operating_units} operating unit(s) · Recorded{' '}
                      {formatReadableDate(col.collection_date)}
                    </p>
                    {col.remarks && <p className="text-xs text-[#8A7C6E]">{col.remarks}</p>}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-lg font-bold text-[#2E6F40] tabular-nums mr-1">
                      {formatPeso(col.amount_collected)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditCollection(col)}
                      aria-label={`Edit collection for ${col.branch_name}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC]"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteColTarget(col)}
                      aria-label={`Delete collection for ${col.branch_name}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#FDECEC] hover:text-[#A63A3A]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Piso Net Expenses (Preserved & Completely Separate from Boarding House) */
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-[#2E2620]">Piso Net Expenses</h2>
            <button
              type="button"
              onClick={openAddExpense}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Add Expense
            </button>
          </div>

          {filteredExpenses.length === 0 ? (
            <EmptyState
              icon={<Receipt className="w-6 h-6" />}
              title="No Piso Net expenses recorded"
              description="Track electricity, ISP bills, computer parts, repairs, and shop expenses here. Records stay separate from Boarding House."
              actionLabel="Add Expense"
              onAction={openAddExpense}
            />
          ) : (
            <div className="space-y-3">
              {filteredExpenses.map((exp) => (
                <div
                  key={exp.id}
                  className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-[#2E2620]">{exp.description}</h3>
                      <span className="text-xs font-medium text-[#6B5E52]">· {exp.category}</span>
                    </div>
                    <p className="text-sm text-[#6B5E52]">
                      {formatReadableDate(exp.expense_date)} · {exp.payment_method}
                      {exp.branch_name ? ` · ${exp.branch_name}` : ' · All Branches'}
                    </p>
                    {exp.remarks && <p className="text-xs text-[#8A7C6E]">{exp.remarks}</p>}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-base font-bold text-[#2E2620] tabular-nums mr-1">
                      {formatPeso(exp.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditExpense(exp)}
                      aria-label={`Edit expense ${exp.description}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC]"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteExpTarget(exp)}
                      aria-label={`Delete expense ${exp.description}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#FDECEC] hover:text-[#A63A3A]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Manage Branches Modal */}
      <Modal
        open={branchModalOpen}
        onClose={() => setBranchModalOpen(false)}
        title="Piso Net Branches"
        subtitle="Add or update Piso Net locations and operating computer units."
      >
        <form
          onSubmit={handleSaveBranch}
          className="p-4 rounded-2xl bg-[#F7F3EC] border border-[#E2D9CB] space-y-3"
        >
          {branchError && (
            <div className="p-2.5 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{branchError}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Branch Name *
              </label>
              <input
                type="text"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="e.g. Main Shop"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Operating Units *
              </label>
              <input
                type="number"
                min="0"
                value={branchUnits}
                onChange={(e) => setBranchUnits(e.target.value)}
                placeholder="8"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Address</label>
            <input
              type="text"
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="flex justify-end gap-2">
            {editingBranch && (
              <button
                type="button"
                onClick={() => {
                  setEditingBranch(null);
                  setBranchName('');
                  setBranchAddress('');
                  setBranchUnits('');
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] bg-white text-sm"
              >
                Cancel Edit
              </button>
            )}
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] text-white text-sm font-semibold"
            >
              {editingBranch ? 'Update Branch' : 'Add Branch'}
            </button>
          </div>
        </form>

        <div className="space-y-2">
          {branches.map((br) => (
            <div
              key={br.id}
              className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 ${
                br.is_archived ? 'bg-[#F4EFE6] opacity-75' : 'bg-white'
              } border-[#E2D9CB]`}
            >
              <div>
                <p className="text-sm font-semibold text-[#2E2620]">
                  {br.name} · {br.operating_units} units
                  {br.is_archived ? ' · Archived' : ''}
                </p>
                {br.address && <p className="text-xs text-[#6B5E52]">{br.address}</p>}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditingBranch(br);
                    setBranchName(br.name);
                    setBranchAddress(br.address);
                    setBranchUnits(String(br.operating_units));
                    setBranchNotes(br.notes);
                  }}
                  aria-label={`Edit ${br.name}`}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#EFE8DC]"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/pisonet/branches/${br.id}`, {
                      method: 'PUT',
                      body: JSON.stringify({is_archived: br.is_archived ? 0 : 1}),
                    });
                    await loadData();
                  }}
                  aria-label={br.is_archived ? `Restore ${br.name}` : `Archive ${br.name}`}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#EFE8DC]"
                >
                  {br.is_archived ? (
                    <RotateCcw className="w-4 h-4" />
                  ) : (
                    <Archive className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteBranchTarget(br)}
                  aria-label={`Delete ${br.name}`}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-[#FDECEC] text-[#A63A3A]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* Monthly Collection Modal */}
      <Modal
        open={colModalOpen}
        onClose={() => setColModalOpen(false)}
        title={editingCol ? 'Edit Monthly Collection' : 'Record Monthly Collection'}
      >
        <form onSubmit={handleSaveCollection} className="space-y-4">
          {colError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{colError}</div>
          )}
          {!editingCol && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold text-[#2E2620] mb-1">Branch *</label>
                <select
                  value={colBranchId}
                  onChange={(e) => {
                    setColBranchId(e.target.value);
                    const b = activeBranches.find((x) => x.id === Number(e.target.value));
                    if (b) setColUnits(String(b.operating_units));
                  }}
                  className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
                >
                  <option value="">Select branch...</option>
                  {activeBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                  Month / Year *
                </label>
                <input
                  type="month"
                  value={colMonth}
                  onChange={(e) => setColMonth(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
                />
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Operating Units *
              </label>
              <input
                type="number"
                min="0"
                value={colUnits}
                onChange={(e) => setColUnits(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Total Collected (₱) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={colAmount}
                onChange={(e) => setColAmount(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Recorded Date *
              </label>
              <input
                type="date"
                value={colDate}
                onChange={(e) => setColDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Remarks</label>
            <input
              type="text"
              value={colRemarks}
              onChange={(e) => setColRemarks(e.target.value)}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setColModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingCol}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white font-semibold"
            >
              {savingCol ? 'Saving...' : 'Save Collection'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Piso Net Expense Modal */}
      <Modal
        open={expModalOpen}
        onClose={() => setExpModalOpen(false)}
        title={editingExp ? 'Edit Piso Net Expense' : 'Add Piso Net Expense'}
      >
        <form onSubmit={handleSaveExpense} className="space-y-4">
          {expError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{expError}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Category *</label>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                {PISONET_EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Branch</label>
              <select
                value={expBranchId}
                onChange={(e) => setExpBranchId(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                <option value="">All / General</option>
                {activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">
              Description *
            </label>
            <input
              type="text"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              placeholder="e.g. Replaced coin slot & mouse"
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Amount (₱) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Date *</label>
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Payment Method
              </label>
              <select
                value={expMethod}
                onChange={(e) => setExpMethod(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                {settings.payment_methods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">Remarks</label>
            <input
              type="text"
              value={expRemarks}
              onChange={(e) => setExpRemarks(e.target.value)}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setExpModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingExp}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white font-semibold"
            >
              {savingExp ? 'Saving...' : 'Save Expense'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteBranchTarget}
        onClose={() => setDeleteBranchTarget(null)}
        onConfirm={async () => {
          if (!deleteBranchTarget) return;
          try {
            await apiRequest(`/api/pisonet/branches/${deleteBranchTarget.id}`, {
              method: 'DELETE',
            });
            setDeleteBranchTarget(null);
            await loadData();
          } catch (err) {
            setDeleteBranchTarget(null);
            setNotice(err instanceof Error ? err.message : 'Cannot delete branch.');
          }
        }}
        title="Delete Branch"
        message={`Delete "${deleteBranchTarget?.name}"? Branches with collections or expenses cannot be deleted and should be archived instead.`}
        confirmLabel="Delete Branch"
        destructive
      />

      <ConfirmDialog
        open={!!deleteColTarget}
        onClose={() => setDeleteColTarget(null)}
        onConfirm={async () => {
          if (!deleteColTarget) return;
          await apiRequest(`/api/pisonet/collections/${deleteColTarget.id}`, {method: 'DELETE'});
          setDeleteColTarget(null);
          await loadData();
        }}
        title="Delete Monthly Collection"
        message={`Delete collection record for ${deleteColTarget?.branch_name} (${formatMonthYear(
          deleteColTarget?.billing_month
        )})?`}
        confirmLabel="Delete"
        destructive
      />

      <ConfirmDialog
        open={!!deleteExpTarget}
        onClose={() => setDeleteExpTarget(null)}
        onConfirm={async () => {
          if (!deleteExpTarget) return;
          await apiRequest(`/api/pisonet/expenses/${deleteExpTarget.id}`, {method: 'DELETE'});
          setDeleteExpTarget(null);
          await loadData();
        }}
        title="Delete Piso Net Expense"
        message={`Delete expense "${deleteExpTarget?.description}"?`}
        confirmLabel="Delete"
        destructive
      />
    </ModuleShell>
  );
};
