import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateWaterBill,
  calculateElectricityUsageAndCharge,
  calculateRentCollectedForMonth,
  canDeleteElectricityReading,
  computeChargeStatus,
  computeRemainingBalance,
  formatMonthYear,
  formatPeso,
  formatReadableDate,
  hasDuplicatePisonetCollection,
  isCurrentOccupant,
  summarizeExpensesAndBills,
} from './businessLogic';

test('formatReadableDate avoids timezone drift and formats ISO or YYYY-MM-DD', () => {
  assert.equal(formatReadableDate('2020-02-01'), 'February 1, 2020');
  assert.equal(formatReadableDate('2020-02-01T00:00:00.000Z'), 'February 1, 2020');
  assert.equal(formatMonthYear('2026-12'), 'December 2026');
  assert.equal(formatPeso(3500), '₱3,500.00');
});

test('isCurrentOccupant treats missing move_out_date as active occupant', () => {
  assert.equal(isCurrentOccupant({move_out_date: null, is_archived: 0}), true);
  assert.equal(isCurrentOccupant({move_out_date: '', is_archived: 0}), true);
  assert.equal(isCurrentOccupant({move_out_date: '2026-11-30', is_archived: 0}), false);
  assert.equal(isCurrentOccupant({move_out_date: null, is_archived: 1}), false);
});

test('computeChargeStatus never marks Paid when balance remains', () => {
  assert.equal(computeChargeStatus(3500, 0), 'Unpaid');
  assert.equal(computeChargeStatus(3500, 1500), 'Partial');
  assert.equal(computeChargeStatus(3500, 3499.99), 'Partial');
  assert.equal(computeChargeStatus(3500, 3500), 'Paid');
  assert.equal(computeRemainingBalance(3500, 1500), 2000);
});

test('calculateRentCollectedForMonth counts only actual rent payments received in selected month', () => {
  const payments = [
    {amount: 1500, payment_date: '2026-12-02', property_id: 1}, // partial rent in Dec, prop 1
    {amount: 2000, payment_date: '2026-12-10', property_id: 1}, // remaining rent in Dec, prop 1
    {amount: 4000, payment_date: '2026-11-28', property_id: 1}, // Nov payment (excluded)
    {amount: 3000, payment_date: '2026-12-05', property_id: 2}, // Dec payment, prop 2
  ];
  assert.equal(calculateRentCollectedForMonth(payments, '2026-12', 1), 3500);
  assert.equal(calculateRentCollectedForMonth(payments, '2026-12', null), 6500);
});

test('electricity reading math and paid-bill deletion guard', () => {
  const {usageKwh, calculatedCharge} = calculateElectricityUsageAndCharge(100, 145.5, 12.5);
  assert.equal(usageKwh, 45.5);
  assert.equal(calculatedCharge, 568.75);

  assert.throws(() => calculateElectricityUsageAndCharge(200, 150, 12));

  assert.equal(
    canDeleteElectricityReading({amount_paid: 0, payment_status: 'Unpaid'}).allowed,
    true
  );
  const blocked = canDeleteElectricityReading({amount_paid: 568.75, payment_status: 'Paid'});
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.reason && blocked.reason.length > 10);
});

test('water allocation divides evenly across occupied rooms with exact centavo sum', () => {
  const rooms = [
    {id: 1, status: 'Occupied' as const, is_archived: 0},
    {id: 2, status: 'Occupied' as const, is_archived: 0},
    {id: 3, status: 'Occupied' as const, is_archived: 0},
    {id: 4, status: 'Vacant' as const, is_archived: 0},
  ];
  const tenants = [
    {id: 10, room_id: 1, move_out_date: null, is_archived: 0},
    {id: 11, room_id: 2, move_out_date: null, is_archived: 0},
    {id: 12, room_id: 3, move_out_date: null, is_archived: 0},
  ];
  const allocations = allocateWaterBill(1000, 'equal_occupied_rooms', rooms, tenants);
  assert.equal(allocations.length, 3);
  const sum = allocations.reduce((acc, a) => acc + a.allocated_amount, 0);
  assert.equal(Math.round(sum * 100) / 100, 1000);
});

test('summarizeExpensesAndBills separates paid cash outflows from unpaid bills without double counting', () => {
  const expenses = [
    {amount: 500, expense_date: '2026-12-03'},
    {amount: 300, expense_date: '2026-11-15'},
  ];
  const bills = [
    {amount: 2400, status: 'Paid' as const, bill_date: '2026-12-01', payment_date: '2026-12-04'},
    {amount: 1200, status: 'Unpaid' as const, bill_date: '2026-12-05', payment_date: null},
  ];
  const dec = summarizeExpensesAndBills(expenses, bills, '2026-12');
  assert.equal(dec.ordinaryExpenses, 500);
  assert.equal(dec.paidBills, 2400);
  assert.equal(dec.unpaidBills, 1200);
  assert.equal(dec.totalCashOutflow, 2900);
});

test('hasDuplicatePisonetCollection catches duplicate branch-month entries', () => {
  const existing = [{id: 1, branch_id: 2, billing_month: '2026-12'}];
  assert.equal(hasDuplicatePisonetCollection(existing, 2, '2026-12'), true);
  assert.equal(hasDuplicatePisonetCollection(existing, 2, '2026-12', 1), false);
  assert.equal(hasDuplicatePisonetCollection(existing, 3, '2026-12'), false);
});
