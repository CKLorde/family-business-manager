import React, {useMemo, useState} from 'react';
import {Edit3, Plus, Receipt, Trash2, Wrench} from 'lucide-react';
import type {
  BhBill,
  BhBillPaymentSnapshot,
  BhExpense,
  BhProperty,
} from '../../types/business';
import {apiRequest, submitWithOfflineSupport} from '../../lib/api';
import {
  formatPeso,
  formatReadableDate,
  getCurrentDateStr,
  summarizeExpensesAndBills,
} from '../../lib/businessLogic';
import {Modal} from '../ui/Modal';
import {ConfirmDialog} from '../ui/ConfirmDialog';
import {EmptyState} from '../ui/EmptyState';

interface ExpensesBillsTabProps {
  properties: BhProperty[];
  selectedPropertyId: number | null;
  expenses: BhExpense[];
  bills: BhBill[];
  paymentMethods: string[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
}

const EXPENSE_CATEGORIES = [
  'Repairs',
  'Cleaning Supplies',
  'Maintenance',
  'Labor',
  'Miscellaneous',
];

const BILL_CATEGORIES = ['Electricity', 'Water', 'Miscellaneous'] as const;

export const ExpensesBillsTab: React.FC<ExpensesBillsTabProps> = ({
  properties,
  selectedPropertyId,
  expenses,
  bills,
  paymentMethods,
  onRefresh,
  onNotice,
}) => {
  const [subView, setSubView] = useState<'expenses' | 'bills'>('expenses');

  // Ordinary Expense Form
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [editingExp, setEditingExp] = useState<BhExpense | null>(null);
  const [expPropId, setExpPropId] = useState('');
  const [expCategory, setExpCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(getCurrentDateStr());
  const [expMethod, setExpMethod] = useState(paymentMethods[0] || 'Cash');
  const [expRemarks, setExpRemarks] = useState('');
  const [expError, setExpError] = useState('');
  const [savingExp, setSavingExp] = useState(false);
  const [deleteExpTarget, setDeleteExpTarget] = useState<BhExpense | null>(null);

  // Bill Filters
  const [billCatFilter, setBillCatFilter] = useState<string>('All');
  const [billStatusFilter, setBillStatusFilter] = useState<'All' | 'Paid' | 'Unpaid'>('All');
  const [billYearFilter, setBillYearFilter] = useState<string>('All');
  const [billMonthFilter, setBillMonthFilter] = useState<string>('All');

  // Bill Form
  const [billModalOpen, setBillModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<BhBill | null>(null);
  const [billPropId, setBillPropId] = useState('');
  const [billCat, setBillCat] = useState<'Electricity' | 'Water' | 'Miscellaneous'>('Electricity');
  const [billDesc, setBillDesc] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billDate, setBillDate] = useState(getCurrentDateStr());
  const [billDueDate, setBillDueDate] = useState('');
  const [billStatus, setBillStatus] = useState<'Paid' | 'Unpaid'>('Unpaid');
  const [billPayDate, setBillPayDate] = useState(getCurrentDateStr());
  const [billPayMethod, setBillPayMethod] = useState(paymentMethods[0] || 'Cash');
  const [billRemarks, setBillRemarks] = useState('');
  const [billError, setBillError] = useState('');
  const [savingBill, setSavingBill] = useState(false);

  // Confirm reverting Paid -> Unpaid
  const [confirmRevertOpen, setConfirmRevertOpen] = useState(false);
  const [pendingBillRevertTarget, setPendingBillRevertTarget] = useState<BhBill | null>(null);
  const [deleteBillTarget, setDeleteBillTarget] = useState<BhBill | null>(null);

  const visibleExpenses = useMemo(() => {
    return expenses.filter(
      (e) =>
        selectedPropertyId == null ||
        e.property_id === selectedPropertyId ||
        e.property_id === null
    );
  }, [expenses, selectedPropertyId]);

  const visibleBills = useMemo(() => {
    return bills.filter((b) => {
      if (
        selectedPropertyId != null &&
        b.property_id !== selectedPropertyId &&
        b.property_id !== null
      ) {
        return false;
      }
      if (billCatFilter !== 'All' && b.category !== billCatFilter) return false;
      if (billStatusFilter !== 'All' && b.status !== billStatusFilter) return false;
      if (billYearFilter !== 'All' && !b.bill_date.startsWith(billYearFilter)) return false;
      if (billMonthFilter !== 'All' && b.bill_date.slice(5, 7) !== billMonthFilter) return false;
      return true;
    });
  }, [bills, selectedPropertyId, billCatFilter, billStatusFilter, billYearFilter, billMonthFilter]);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const b of bills) {
      if (b.bill_date.length >= 4) years.add(b.bill_date.slice(0, 4));
    }
    return Array.from(years).sort().reverse();
  }, [bills]);

  const totals = useMemo(
    () =>
      summarizeExpensesAndBills(
        visibleExpenses,
        bills.filter(
          (b) =>
            selectedPropertyId == null ||
            b.property_id === selectedPropertyId ||
            b.property_id === null
        )
      ),
    [visibleExpenses, bills, selectedPropertyId]
  );

  // --- Ordinary Expense Handlers ---
  const openAddExpense = () => {
    setEditingExp(null);
    setExpPropId(selectedPropertyId ? String(selectedPropertyId) : '');
    setExpCategory(EXPENSE_CATEGORIES[0]);
    setExpDesc('');
    setExpAmount('');
    setExpDate(getCurrentDateStr());
    setExpMethod(paymentMethods[0] || 'Cash');
    setExpRemarks('');
    setExpError('');
    setExpModalOpen(true);
  };

  const openEditExpense = (exp: BhExpense) => {
    setEditingExp(exp);
    setExpPropId(exp.property_id ? String(exp.property_id) : '');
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
        property_id: expPropId ? Number(expPropId) : null,
        category: expCategory,
        description: expDesc.trim(),
        amount: amt,
        expense_date: expDate,
        payment_method: expMethod,
        remarks: expRemarks.trim(),
      };
      if (editingExp) {
        await apiRequest(`/api/bh/expenses/${editingExp.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setExpModalOpen(false);
        await onRefresh();
      } else {
        const res = await submitWithOfflineSupport({
          endpoint: '/api/bh/expenses',
          offlineType: 'bh_expense',
          label: `Boarding House Expense · ${expDesc.trim()}`,
          amount: amt,
          payload,
        });
        setExpModalOpen(false);
        if (res.queuedOffline) {
          onNotice('Expense saved offline (Pending Sync). It will sync when internet returns.');
        } else {
          await onRefresh();
        }
      }
    } catch (err) {
      setExpError(err instanceof Error ? err.message : 'Failed to save expense.');
    } finally {
      setSavingExp(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!deleteExpTarget) return;
    await apiRequest(`/api/bh/expenses/${deleteExpTarget.id}`, {method: 'DELETE'});
    setDeleteExpTarget(null);
    await onRefresh();
  };

  // --- Bill Handlers ---
  const openAddBill = () => {
    setEditingBill(null);
    setBillPropId(selectedPropertyId ? String(selectedPropertyId) : '');
    setBillCat('Electricity');
    setBillDesc('');
    setBillAmount('');
    setBillDate(getCurrentDateStr());
    setBillDueDate('');
    setBillStatus('Unpaid');
    setBillPayDate(getCurrentDateStr());
    setBillPayMethod(paymentMethods[0] || 'Cash');
    setBillRemarks('');
    setBillError('');
    setBillModalOpen(true);
  };

  const openEditBill = (b: BhBill) => {
    setEditingBill(b);
    setBillPropId(b.property_id ? String(b.property_id) : '');
    setBillCat(b.category);
    setBillDesc(b.description);
    setBillAmount(String(b.amount));
    setBillDate(b.bill_date);
    setBillDueDate(b.due_date || '');
    setBillStatus(b.status);
    setBillPayDate(b.payment_date || getCurrentDateStr());
    setBillPayMethod(b.payment_method || paymentMethods[0] || 'Cash');
    setBillRemarks(b.remarks);
    setBillError('');
    setBillModalOpen(true);
  };

  const executeSaveBill = async (billToUpdate: BhBill | null, overrideStatus?: 'Paid' | 'Unpaid') => {
    const statusToSave = overrideStatus ?? billStatus;
    const payload = billToUpdate && overrideStatus
      ? {status: overrideStatus}
      : {
          property_id: billPropId ? Number(billPropId) : null,
          category: billCat,
          description: billDesc.trim(),
          amount: Number(billAmount),
          bill_date: billDate,
          due_date: billDueDate.trim() || null,
          status: statusToSave,
          payment_date: statusToSave === 'Paid' ? billPayDate : null,
          payment_method: statusToSave === 'Paid' ? billPayMethod : '',
          remarks: billRemarks.trim(),
        };

    if (billToUpdate) {
      await apiRequest(`/api/bh/bills/${billToUpdate.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await apiRequest('/api/bh/bills', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    await onRefresh();
  };

  const handleSaveBillForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!billDesc.trim()) {
      setBillError('Description / provider is required.');
      return;
    }
    const amt = Number(billAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setBillError('Bill amount must be greater than zero.');
      return;
    }
    if (editingBill && editingBill.status === 'Paid' && billStatus === 'Unpaid') {
      setConfirmRevertOpen(true);
      return;
    }

    setSavingBill(true);
    setBillError('');
    try {
      await executeSaveBill(editingBill);
      setBillModalOpen(false);
    } catch (err) {
      setBillError(err instanceof Error ? err.message : 'Failed to save bill.');
    } finally {
      setSavingBill(false);
    }
  };

  const handleQuickToggleBill = async (b: BhBill) => {
    if (b.status === 'Paid') {
      setPendingBillRevertTarget(b);
      return;
    }
    await apiRequest(`/api/bh/bills/${b.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        status: 'Paid',
        payment_date: getCurrentDateStr(),
        payment_method: b.payment_method || paymentMethods[0] || 'Cash',
      }),
    });
    await onRefresh();
  };

  const parsePrevHistory = (raw: string): BhBillPaymentSnapshot[] => {
    try {
      const parsed = JSON.parse(raw || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  return (
    <div className="space-y-5">
      {/* Separate Summary Strip (Never double-counts Unpaid Bills as Cash Expenses) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4">
          <p className="text-xs font-semibold text-[#6B5E52]">Ordinary Paid Expenses</p>
          <p className="text-xl font-bold text-[#2E2620] tabular-nums mt-1">
            {formatPeso(totals.ordinaryExpenses)}
          </p>
        </div>
        <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4">
          <p className="text-xs font-semibold text-[#6B5E52]">Paid Utility &amp; Other Bills</p>
          <p className="text-xl font-bold text-[#2E6F40] tabular-nums mt-1">
            {formatPeso(totals.paidBills)}
          </p>
        </div>
        <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4">
          <p className="text-xs font-semibold text-[#6B5E52]">
            Outstanding Unpaid Bills (Obligations)
          </p>
          <p className="text-xl font-bold text-[#9A5B13] tabular-nums mt-1">
            {formatPeso(totals.unpaidBills)}
          </p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[#EFE8DC] border border-[#E2D9CB] self-start">
          <button
            type="button"
            onClick={() => setSubView('expenses')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subView === 'expenses'
                ? 'bg-[#FFFDF9] text-[#2E2620] shadow-xs'
                : 'text-[#6B5E52] hover:text-[#2E2620]'
            }`}
          >
            <Wrench className="w-4 h-4" />
            Operating Expenses ({visibleExpenses.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('bills')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subView === 'bills'
                ? 'bg-[#FFFDF9] text-[#2E2620] shadow-xs'
                : 'text-[#6B5E52] hover:text-[#2E2620]'
            }`}
          >
            <Receipt className="w-4 h-4" />
            Bills ({visibleBills.length})
          </button>
        </div>

        {subView === 'expenses' ? (
          <button
            type="button"
            onClick={openAddExpense}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Expense
          </button>
        ) : (
          <button
            type="button"
            onClick={openAddBill}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Bill
          </button>
        )}
      </div>

      {subView === 'expenses' ? (
        visibleExpenses.length === 0 ? (
          <EmptyState
            icon={<Wrench className="w-6 h-6" />}
            title="No operating expenses recorded"
            description="Log repairs, cleaning supplies, maintenance, labor, or miscellaneous purchases for your boarding houses."
            actionLabel="Add Expense"
            onAction={openAddExpense}
          />
        ) : (
          <div className="space-y-3">
            {visibleExpenses.map((exp) => (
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
                    {exp.property_name ? ` · ${exp.property_name}` : ' · All Properties'}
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
        )
      ) : (
        <div className="space-y-4">
          {/* Bill Filters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#6B5E52] mb-1">Category</label>
              <select
                aria-label="Filter bills by category"
                value={billCatFilter}
                onChange={(e) => setBillCatFilter(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[#D4C9B8] bg-white text-sm"
              >
                <option value="All">All Categories</option>
                {BILL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#6B5E52] mb-1">Status</label>
              <select
                aria-label="Filter bills by status"
                value={billStatusFilter}
                onChange={(e) => setBillStatusFilter(e.target.value as 'All' | 'Paid' | 'Unpaid')}
                className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[#D4C9B8] bg-white text-sm"
              >
                <option value="All">All Statuses</option>
                <option value="Unpaid">Unpaid</option>
                <option value="Paid">Paid</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#6B5E52] mb-1">Month</label>
              <select
                aria-label="Filter bills by month"
                value={billMonthFilter}
                onChange={(e) => setBillMonthFilter(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[#D4C9B8] bg-white text-sm"
              >
                <option value="All">All Months</option>
                {Array.from({length: 12}, (_, i) => {
                  const m = String(i + 1).padStart(2, '0');
                  return (
                    <option key={m} value={m}>
                      {new Date(2020, i, 1).toLocaleString('en-US', {month: 'long'})}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#6B5E52] mb-1">Year</label>
              <select
                aria-label="Filter bills by year"
                value={billYearFilter}
                onChange={(e) => setBillYearFilter(e.target.value)}
                className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[#D4C9B8] bg-white text-sm"
              >
                <option value="All">All Years</option>
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {visibleBills.length === 0 ? (
            <EmptyState
              icon={<Receipt className="w-6 h-6" />}
              title="No bills match your filters"
              description="Add recurring electricity, water, or miscellaneous bills and track their Paid or Unpaid status."
              actionLabel="Add Bill"
              onAction={openAddBill}
            />
          ) : (
            <div className="space-y-3">
              {visibleBills.map((bill) => {
                const isPaid = bill.status === 'Paid';
                const prevHistory = parsePrevHistory(bill.previous_payment_history);
                return (
                  <div
                    key={bill.id}
                    className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-[#2E2620]">
                          {bill.description}
                        </h3>
                        <span className="text-xs font-medium text-[#6B5E52]">
                          · {bill.category}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold ${
                            isPaid
                              ? 'bg-[#E8F3EB] text-[#2E6F40]'
                              : 'bg-[#FBF3E4] text-[#9A5B13]'
                          }`}
                        >
                          {bill.status}
                        </span>
                      </div>
                      <p className="text-sm text-[#6B5E52] tabular-nums">
                        Bill Date: {formatReadableDate(bill.bill_date)}
                        {bill.due_date ? ` · Due: ${formatReadableDate(bill.due_date)}` : ''}
                        {bill.property_name ? ` · ${bill.property_name}` : ''}
                      </p>
                      {isPaid && bill.payment_date && (
                        <p className="text-xs font-medium text-[#2E6F40]">
                          Paid on {formatReadableDate(bill.payment_date)}
                          {bill.payment_method ? ` via ${bill.payment_method}` : ''}
                        </p>
                      )}
                      {prevHistory.length > 0 && (
                        <p className="text-xs text-[#6B5E52]">
                          Previous payment recorded on{' '}
                          {formatReadableDate(prevHistory[prevHistory.length - 1].payment_date)} (
                          {prevHistory[prevHistory.length - 1].payment_method})
                        </p>
                      )}
                      {bill.remarks && <p className="text-xs text-[#8A7C6E]">{bill.remarks}</p>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="text-base font-bold text-[#2E2620] tabular-nums mr-1">
                        {formatPeso(bill.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleQuickToggleBill(bill)}
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-semibold border transition-colors ${
                          isPaid
                            ? 'bg-[#E8F3EB] border-[#B8D8C0] text-[#2E6F40] hover:bg-[#D9ECDD]'
                            : 'bg-[#4D6B53] border-[#4D6B53] text-white hover:bg-[#3B5540]'
                        }`}
                      >
                        {isPaid ? 'Paid · Mark Unpaid' : 'Mark Paid'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditBill(bill)}
                        aria-label={`Edit bill ${bill.description}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B5E52] hover:bg-[#EFE8DC]"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteBillTarget(bill)}
                        aria-label={`Delete bill ${bill.description}`}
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
      )}

      {/* Ordinary Expense Modal */}
      <Modal
        open={expModalOpen}
        onClose={() => setExpModalOpen(false)}
        title={editingExp ? 'Edit Expense' : 'Add Boarding House Expense'}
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
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Property</label>
              <select
                value={expPropId}
                onChange={(e) => setExpPropId(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                <option value="">All / General</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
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
              placeholder="e.g. Faucet replacement for Room 102"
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
                {paymentMethods.map((m) => (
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
              placeholder="Optional notes"
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setExpModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingExp}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold disabled:opacity-60"
            >
              {savingExp ? 'Saving...' : 'Save Expense'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Bill Modal */}
      <Modal
        open={billModalOpen}
        onClose={() => setBillModalOpen(false)}
        title={editingBill ? 'Edit Bill' : 'Add Bill'}
      >
        <form onSubmit={handleSaveBillForm} className="space-y-4">
          {billError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-sm text-[#A63A3A]">{billError}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Category *</label>
              <select
                value={billCat}
                onChange={(e) =>
                  setBillCat(e.target.value as 'Electricity' | 'Water' | 'Miscellaneous')
                }
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                {BILL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">Property</label>
              <select
                value={billPropId}
                onChange={(e) => setBillPropId(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              >
                <option value="">All / General</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">
              Description / Provider *
            </label>
            <input
              type="text"
              value={billDesc}
              onChange={(e) => setBillDesc(e.target.value)}
              placeholder="e.g. CEPALCO Electric Bill"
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
                value={billAmount}
                onChange={(e) => setBillAmount(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Bill Date *
              </label>
              <input
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                Due Date (Optional)
              </label>
              <input
                type="date"
                value={billDueDate}
                onChange={(e) => setBillDueDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
              />
            </div>
          </div>

          <div>
            <span className="block text-sm font-semibold text-[#2E2620] mb-1.5">Status *</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBillStatus('Unpaid')}
                className={`min-h-[44px] rounded-xl border font-semibold text-sm ${
                  billStatus === 'Unpaid'
                    ? 'bg-[#FBF3E4] border-[#D99B4E] text-[#9A5B13]'
                    : 'bg-white border-[#D4C9B8] text-[#6B5E52]'
                }`}
              >
                Unpaid
              </button>
              <button
                type="button"
                onClick={() => setBillStatus('Paid')}
                className={`min-h-[44px] rounded-xl border font-semibold text-sm ${
                  billStatus === 'Paid'
                    ? 'bg-[#E8F3EB] border-[#4D6B53] text-[#2E6F40]'
                    : 'bg-white border-[#D4C9B8] text-[#6B5E52]'
                }`}
              >
                Paid
              </button>
            </div>
          </div>

          {billStatus === 'Paid' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#E8F3EB]/60 border border-[#C6DFCC]">
              <div>
                <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                  Payment Date *
                </label>
                <input
                  type="date"
                  value={billPayDate}
                  onChange={(e) => setBillPayDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-1.5 rounded-xl border border-[#D4C9B8] bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#2E2620] mb-1">
                  Payment Method
                </label>
                <select
                  value={billPayMethod}
                  onChange={(e) => setBillPayMethod(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-1.5 rounded-xl border border-[#D4C9B8] bg-white text-sm"
                >
                  {paymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-semibold text-[#2E2620] mb-1">
              Remarks (Optional)
            </label>
            <input
              type="text"
              value={billRemarks}
              onChange={(e) => setBillRemarks(e.target.value)}
              className="w-full min-h-[48px] px-3.5 py-2 rounded-xl border border-[#D4C9B8] bg-white text-base"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBillModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4C9B8] text-base font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingBill}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#4D6B53] hover:bg-[#3B5540] text-white text-base font-semibold disabled:opacity-60"
            >
              {savingBill ? 'Saving...' : 'Save Bill'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmRevertOpen}
        onClose={() => setConfirmRevertOpen(false)}
        onConfirm={async () => {
          setConfirmRevertOpen(false);
          setSavingBill(true);
          try {
            await executeSaveBill(editingBill, 'Unpaid');
            setBillModalOpen(false);
          } finally {
            setSavingBill(false);
          }
        }}
        title="Mark Paid Bill as Unpaid?"
        message="This bill was previously marked Paid. Changing it back to Unpaid will move it to Outstanding Bills while preserving the previous payment record in the bill's history."
        confirmLabel="Change to Unpaid"
      />

      <ConfirmDialog
        open={!!pendingBillRevertTarget}
        onClose={() => setPendingBillRevertTarget(null)}
        onConfirm={async () => {
          if (!pendingBillRevertTarget) return;
          await executeSaveBill(pendingBillRevertTarget, 'Unpaid');
          setPendingBillRevertTarget(null);
        }}
        title="Mark Paid Bill as Unpaid?"
        message={`Changing "${pendingBillRevertTarget?.description}" back to Unpaid will preserve its previous payment date in history and treat this amount as an unpaid bill again.`}
        confirmLabel="Change to Unpaid"
      />

      <ConfirmDialog
        open={!!deleteExpTarget}
        onClose={() => setDeleteExpTarget(null)}
        onConfirm={handleDeleteExpense}
        title="Delete Expense"
        message={`Delete operating expense "${deleteExpTarget?.description}"?`}
        confirmLabel="Delete"
        destructive
      />

      <ConfirmDialog
        open={!!deleteBillTarget}
        onClose={() => setDeleteBillTarget(null)}
        onConfirm={async () => {
          if (!deleteBillTarget) return;
          await apiRequest(`/api/bh/bills/${deleteBillTarget.id}`, {method: 'DELETE'});
          setDeleteBillTarget(null);
          await onRefresh();
        }}
        title="Delete Bill"
        message={`Delete bill "${deleteBillTarget?.description}"?`}
        confirmLabel="Delete"
        destructive
      />
    </div>
  );
};
