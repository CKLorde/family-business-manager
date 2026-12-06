import React from 'react';
import type {
  BhBill,
  BhElectricityReading,
  BhExpense,
  BhProperty,
  BhRentCharge,
  BhRentPayment,
  BhWaterBill,
} from '../../types/business';
import {
  calculateRentCollectedForMonth,
  formatMonthYear,
  formatPeso,
  roundCurrency,
  summarizeExpensesAndBills,
} from '../../lib/businessLogic';

interface ReportsViewProps {
  properties: BhProperty[];
  selectedPropertyId: number | null;
  onSelectProperty: (id: number | null) => void;
  selectedMonth: string;
  onChangeMonth: (month: string) => void;
  charges: BhRentCharge[];
  payments: BhRentPayment[];
  electricityReadings: BhElectricityReading[];
  waterBills: BhWaterBill[];
  expenses: BhExpense[];
  bills: BhBill[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  properties,
  selectedPropertyId,
  onSelectProperty,
  selectedMonth,
  onChangeMonth,
  charges,
  payments,
  electricityReadings,
  waterBills,
  expenses,
  bills,
}) => {
  const filterProp = <T extends {property_id: number | null}>(items: T[]) =>
    selectedPropertyId == null ? items : items.filter((i) => i.property_id === selectedPropertyId);

  const monthPayments = filterProp(payments);
  const rentCollected = calculateRentCollectedForMonth(
    monthPayments,
    selectedMonth,
    selectedPropertyId
  );

  const monthCharges = filterProp(charges).filter(
    (c) => !selectedMonth || c.billing_month === selectedMonth
  );
  const unpaidRent = roundCurrency(
    monthCharges.reduce((acc, c) => acc + c.remaining_balance, 0)
  );

  const monthElec = filterProp(electricityReadings).filter(
    (e) => !selectedMonth || e.billing_month === selectedMonth
  );
  const electricityCollected = roundCurrency(
    monthElec.reduce((acc, e) => acc + Number(e.amount_paid || 0), 0)
  );
  const electricityUnpaid = roundCurrency(
    monthElec.reduce(
      (acc, e) => acc + Math.max(0, Number(e.calculated_charge) - Number(e.amount_paid)),
      0
    )
  );

  const monthWater = filterProp(waterBills).filter(
    (w) => !selectedMonth || w.billing_month === selectedMonth
  );
  const waterCollected = roundCurrency(
    monthWater.reduce(
      (acc, w) => acc + w.allocations.reduce((s, a) => s + Number(a.amount_paid || 0), 0),
      0
    )
  );
  const waterUnpaid = roundCurrency(
    monthWater.reduce(
      (acc, w) =>
        acc +
        w.allocations.reduce(
          (s, a) => s + Math.max(0, Number(a.allocated_amount) - Number(a.amount_paid)),
          0
        ),
      0
    )
  );

  const filteredExpenses =
    selectedPropertyId == null
      ? expenses
      : expenses.filter((e) => e.property_id === selectedPropertyId || e.property_id === null);
  const filteredBills =
    selectedPropertyId == null
      ? bills
      : bills.filter((b) => b.property_id === selectedPropertyId || b.property_id === null);

  const expSummary = summarizeExpensesAndBills(filteredExpenses, filteredBills, selectedMonth);

  const totalCollections = roundCurrency(rentCollected + electricityCollected + waterCollected);
  const totalReceivables = roundCurrency(unpaidRent + electricityUnpaid + waterUnpaid);

  return (
    <div className="space-y-5">
      <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#2E2620]">Boarding House Reports</h2>
          <p className="text-sm text-[#6B5E52] mt-0.5">
            Monthly summary for {formatMonthYear(selectedMonth)}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full sm:w-auto">
          <div>
            <label
              htmlFor="report-property"
              className="block text-xs font-semibold text-[#6B5E52] mb-1"
            >
              Property Filter
            </label>
            <select
              id="report-property"
              value={selectedPropertyId ?? ''}
              onChange={(e) => onSelectProperty(e.target.value ? Number(e.target.value) : null)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] bg-white text-sm text-[#2E2620]"
            >
              <option value="">All Properties</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="report-month"
              className="block text-xs font-semibold text-[#6B5E52] mb-1"
            >
              Billing Month
            </label>
            <input
              id="report-month"
              type="month"
              value={selectedMonth}
              onChange={(e) => onChangeMonth(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[#D4C9B8] bg-white text-sm text-[#2E2620]"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Collections & Receivables */}
        <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-bold text-[#2E2620]">Collections &amp; Tenant Balances</h3>
          <div className="divide-y divide-[#EFE8DC] text-sm">
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#4A3F36]">Rent Collected</span>
              <span className="font-semibold text-[#2E6F40] tabular-nums">
                {formatPeso(rentCollected)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#4A3F36]">Electricity Collected</span>
              <span className="font-semibold text-[#2E6F40] tabular-nums">
                {formatPeso(electricityCollected)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#4A3F36]">Water Collected</span>
              <span className="font-semibold text-[#2E6F40] tabular-nums">
                {formatPeso(waterCollected)}
              </span>
            </div>
            <div className="py-3 flex items-center justify-between text-base font-bold">
              <span className="text-[#2E2620]">Total Collections Received</span>
              <span className="text-[#2E6F40] tabular-nums">{formatPeso(totalCollections)}</span>
            </div>
          </div>

          <div className="pt-2 border-t border-[#E2D9CB] divide-y divide-[#EFE8DC] text-sm">
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#4A3F36]">Unpaid Rent</span>
              <span className="font-semibold text-[#9A5B13] tabular-nums">
                {formatPeso(unpaidRent)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#4A3F36]">Unpaid Electricity Shares</span>
              <span className="font-semibold text-[#9A5B13] tabular-nums">
                {formatPeso(electricityUnpaid)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#4A3F36]">Unpaid Water Shares</span>
              <span className="font-semibold text-[#9A5B13] tabular-nums">
                {formatPeso(waterUnpaid)}
              </span>
            </div>
            <div className="py-3 flex items-center justify-between text-base font-bold">
              <span className="text-[#2E2620]">Total Unpaid Tenant Balances</span>
              <span className="text-[#9A5B13] tabular-nums">{formatPeso(totalReceivables)}</span>
            </div>
          </div>
        </div>

        {/* Expenses & Bills */}
        <div className="bg-[#FFFDF9] border border-[#E2D9CB] rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-bold text-[#2E2620]">Expenses &amp; Utility Bills</h3>
          <div className="divide-y divide-[#EFE8DC] text-sm">
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#4A3F36]">Ordinary Operating Expenses (Paid)</span>
              <span className="font-semibold text-[#2E2620] tabular-nums">
                {formatPeso(expSummary.ordinaryExpenses)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <span className="text-[#4A3F36]">Paid Utility &amp; Recurring Bills</span>
              <span className="font-semibold text-[#2E2620] tabular-nums">
                {formatPeso(expSummary.paidBills)}
              </span>
            </div>
            <div className="py-3 flex items-center justify-between text-base font-bold">
              <span className="text-[#2E2620]">Total Actual Cash Outflow</span>
              <span className="text-[#2E2620] tabular-nums">
                {formatPeso(expSummary.totalCashOutflow)}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-[#E2D9CB] space-y-2">
            <div className="flex items-center justify-between text-base font-bold">
              <span className="text-[#2E2620]">Outstanding Unpaid Bills</span>
              <span className="text-[#9A5B13] tabular-nums">
                {formatPeso(expSummary.unpaidBills)}
              </span>
            </div>
            <p className="text-xs text-[#6B5E52] leading-relaxed">
              Unpaid bills are tracked separately as outstanding obligations and are not counted as
              paid cash expenses until marked Paid.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
