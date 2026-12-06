import type {
  BhBill,
  BhElectricityReading,
  BhExpense,
  BhRentPayment,
  BhRoom,
  BhTenant,
  PaymentStatus,
  PisonetCollection,
  WaterAllocationMethod,
} from '../types/business';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function roundCurrency(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function formatPeso(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `₱${safe.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Formats YYYY-MM-DD (or an ISO prefix) strictly using calendar components
 * without timezone shifting, e.g. "2020-02-01" -> "February 1, 2020".
 */
export function formatReadableDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return dateStr;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return dateStr;
  return `${MONTH_NAMES[monthIdx]} ${day}, ${year}`;
}

export function formatMonthYear(monthStr: string | null | undefined): string {
  if (!monthStr) return '—';
  const match = /^(\d{4})-(\d{2})/.exec(monthStr.trim());
  if (!match) return monthStr;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return monthStr;
  return `${MONTH_NAMES[monthIdx]} ${year}`;
}

export function getCurrentDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthStr(): string {
  return getCurrentDateStr().slice(0, 7);
}

/**
 * A tenant without a move-out date (and not archived) is a current occupant.
 */
export function isCurrentOccupant(
  tenant: Pick<BhTenant, 'move_out_date' | 'is_archived'>
): boolean {
  return !tenant.is_archived && (!tenant.move_out_date || tenant.move_out_date.trim() === '');
}

/**
 * Never marks a charge Paid if any balance remains.
 */
export function computeChargeStatus(amountDue: number, amountPaid: number): PaymentStatus {
  const due = roundCurrency(amountDue);
  const paid = roundCurrency(amountPaid);
  if (due <= 0) return 'Paid';
  const remaining = roundCurrency(due - paid);
  if (remaining <= 0) return 'Paid';
  if (paid > 0) return 'Partial';
  return 'Unpaid';
}

export function computeRemainingBalance(amountDue: number, amountPaid: number): number {
  return Math.max(0, roundCurrency(roundCurrency(amountDue) - roundCurrency(amountPaid)));
}

/**
 * "Rent Collected This Month":
 * Sums ONLY actual rent payments received in the given YYYY-MM month.
 * Strictly excludes electricity payments, water payments, unpaid rent charges,
 * and outstanding balances; includes partial rent payments received.
 */
export function calculateRentCollectedForMonth(
  payments: Pick<BhRentPayment, 'amount' | 'payment_date' | 'property_id'>[],
  billingMonth: string,
  propertyId?: number | null
): number {
  let total = 0;
  for (const p of payments) {
    if (propertyId != null && p.property_id !== propertyId) continue;
    if (p.payment_date && p.payment_date.startsWith(billingMonth)) {
      total += Number(p.amount) || 0;
    }
  }
  return roundCurrency(total);
}

export function calculateElectricityUsageAndCharge(
  previousReading: number,
  currentReading: number,
  ratePerKwh: number
): {usageKwh: number; calculatedCharge: number} {
  if (currentReading < previousReading) {
    throw new Error('Current reading cannot be less than previous reading.');
  }
  if (ratePerKwh < 0) {
    throw new Error('Rate per kWh cannot be negative.');
  }
  const usageKwh = roundCurrency(currentReading - previousReading);
  const calculatedCharge = roundCurrency(usageKwh * ratePerKwh);
  return {usageKwh, calculatedCharge};
}

/**
 * Protects paid or partially paid electricity bills from silent deletion.
 */
export function canDeleteElectricityReading(
  reading: Pick<BhElectricityReading, 'amount_paid' | 'payment_status'>
): {allowed: boolean; reason?: string} {
  if (reading.payment_status === 'Paid' || Number(reading.amount_paid) > 0) {
    return {
      allowed: false,
      reason:
        'This meter reading already has recorded payment(s). To protect financial history, resolve or clear the utility payment before deleting this reading.',
    };
  }
  return {allowed: true};
}

export interface WaterAllocationTarget {
  room_id: number;
  tenant_id: number | null;
  weight?: number;
  manual_amount?: number;
}

/**
 * Allocates a shared property water bill across rooms/tenants based on the configured method,
 * assigning any rounding centavo difference to the final target so the total matches exactly.
 */
export function allocateWaterBill(
  totalAmount: number,
  method: WaterAllocationMethod,
  rooms: Pick<BhRoom, 'id' | 'status' | 'is_archived'>[],
  tenants: Pick<BhTenant, 'id' | 'room_id' | 'move_out_date' | 'is_archived'>[],
  manualEntries?: {room_id: number; tenant_id: number | null; amount: number}[]
): {room_id: number; tenant_id: number | null; allocated_amount: number}[] {
  const total = roundCurrency(totalAmount);
  if (total <= 0) {
    throw new Error('Water bill total amount must be greater than zero.');
  }

  const activeRooms = rooms.filter((r) => !r.is_archived);
  const activeTenants = tenants.filter((t) => isCurrentOccupant(t) && t.room_id != null);

  if (method === 'manual') {
    if (!manualEntries || manualEntries.length === 0) {
      throw new Error('Manual allocation requires room amounts.');
    }
    const sumManual = roundCurrency(manualEntries.reduce((acc, e) => acc + Number(e.amount || 0), 0));
    if (Math.abs(sumManual - total) > 0.01) {
      throw new Error(
        `Manual allocations (${formatPeso(sumManual)}) must equal total water bill (${formatPeso(total)}).`
      );
    }
    return manualEntries.map((e) => ({
      room_id: e.room_id,
      tenant_id: e.tenant_id,
      allocated_amount: roundCurrency(e.amount),
    }));
  }

  let targets: WaterAllocationTarget[] = [];

  if (method === 'per_tenant') {
    if (activeTenants.length === 0) {
      throw new Error('No active occupants found for per-tenant allocation.');
    }
    targets = activeTenants.map((t) => ({
      room_id: t.room_id as number,
      tenant_id: t.id,
    }));
  } else if (method === 'equal_occupied_rooms') {
    const occupiedRoomIds = new Set(
      activeTenants.map((t) => t.room_id as number)
    );
    for (const r of activeRooms) {
      if (r.status === 'Occupied') occupiedRoomIds.add(r.id);
    }
    const occupiedRooms = activeRooms.filter((r) => occupiedRoomIds.has(r.id));
    if (occupiedRooms.length === 0) {
      throw new Error('No occupied rooms found for equal occupied-room allocation.');
    }
    targets = occupiedRooms.map((r) => {
      const tenant = activeTenants.find((t) => t.room_id === r.id);
      return {room_id: r.id, tenant_id: tenant ? tenant.id : null};
    });
  } else {
    // equal_all_rooms
    if (activeRooms.length === 0) {
      throw new Error('No active rooms found in this property.');
    }
    targets = activeRooms.map((r) => {
      const tenant = activeTenants.find((t) => t.room_id === r.id);
      return {room_id: r.id, tenant_id: tenant ? tenant.id : null};
    });
  }

  const count = targets.length;
  const baseShare = Math.floor((total * 100) / count) / 100;
  let running = 0;

  return targets.map((t, index) => {
    const isLast = index === count - 1;
    const allocated = isLast ? roundCurrency(total - running) : roundCurrency(baseShare);
    running = roundCurrency(running + allocated);
    return {
      room_id: t.room_id,
      tenant_id: t.tenant_id,
      allocated_amount: allocated,
    };
  });
}

/**
 * Separates ordinary operating expenses, paid bills (cash outflows), and unpaid bills
 * (outstanding obligations) without ever double-counting bills as ordinary expenses.
 */
export function summarizeExpensesAndBills(
  expenses: Pick<BhExpense, 'amount' | 'expense_date'>[],
  bills: Pick<BhBill, 'amount' | 'status' | 'bill_date' | 'payment_date'>[],
  monthFilter?: string
): {
  ordinaryExpenses: number;
  paidBills: number;
  unpaidBills: number;
  totalCashOutflow: number;
} {
  const filteredExpenses = monthFilter
    ? expenses.filter((e) => e.expense_date.startsWith(monthFilter))
    : expenses;

  const ordinaryExpenses = roundCurrency(
    filteredExpenses.reduce((acc, e) => acc + Number(e.amount || 0), 0)
  );

  const paidBills = roundCurrency(
    bills
      .filter((b) => {
        if (b.status !== 'Paid') return false;
        if (!monthFilter) return true;
        const dateToCheck = b.payment_date || b.bill_date;
        return dateToCheck.startsWith(monthFilter);
      })
      .reduce((acc, b) => acc + Number(b.amount || 0), 0)
  );

  const unpaidBills = roundCurrency(
    bills
      .filter((b) => {
        if (b.status !== 'Unpaid') return false;
        if (!monthFilter) return true;
        return b.bill_date.startsWith(monthFilter);
      })
      .reduce((acc, b) => acc + Number(b.amount || 0), 0)
  );

  return {
    ordinaryExpenses,
    paidBills,
    unpaidBills,
    totalCashOutflow: roundCurrency(ordinaryExpenses + paidBills),
  };
}

export function hasDuplicatePisonetCollection(
  existingCollections: Pick<PisonetCollection, 'id' | 'branch_id' | 'billing_month'>[],
  branchId: number,
  billingMonth: string,
  ignoreId?: number
): boolean {
  return existingCollections.some(
    (c) => c.branch_id === branchId && c.billing_month === billingMonth && c.id !== ignoreId
  );
}
