export type BusinessModule = 'boarding_house' | 'wifi' | 'pisonet';

export interface AppSettings {
  app_title: string;
  payment_methods: string[];
}

export interface BhProperty {
  id: number;
  name: string;
  address: string;
  notes: string;
  is_archived: number;
  created_at: string;
}

export type RoomStatus = 'Vacant' | 'Occupied' | 'Maintenance';

export interface BhRoom {
  id: number;
  property_id: number;
  room_number: string;
  monthly_rate: number;
  status: RoomStatus;
  details: string;
  is_archived: number;
  created_at: string;
}

export interface BhTenant {
  id: number;
  full_name: string;
  contact: string;
  property_id: number;
  room_id: number | null;
  agreed_rent: number;
  move_in_date: string;
  move_out_date: string | null;
  remarks: string;
  is_archived: number;
  created_at: string;
  property_name?: string;
  room_number?: string | null;
}

export interface BhOccupancyHistory {
  id: number;
  tenant_id: number;
  property_id: number;
  room_id: number | null;
  property_name?: string;
  room_number?: string | null;
  agreed_rent: number;
  move_in_date: string;
  move_out_date: string | null;
  remarks: string;
  created_at: string;
}

export type PaymentStatus = 'Unpaid' | 'Partial' | 'Paid';

export interface BhRentCharge {
  id: number;
  property_id: number;
  room_id: number;
  tenant_id: number;
  billing_month: string; // YYYY-MM
  amount_due: number;
  due_date: string;
  notes: string;
  created_at: string;
  amount_paid: number;
  remaining_balance: number;
  status: PaymentStatus;
  room_number?: string;
  tenant_name?: string;
}

export interface BhRentPayment {
  id: number;
  client_tx_id: string | null;
  charge_id: number;
  property_id: number;
  tenant_id: number;
  amount: number;
  payment_date: string; // YYYY-MM-DD
  payment_method: string;
  remarks: string;
  created_at: string;
  tenant_name?: string;
  room_number?: string;
  billing_month?: string;
}

export interface BhElectricityReading {
  id: number;
  property_id: number;
  room_id: number;
  room_number?: string;
  reading_date: string;
  billing_month: string;
  previous_reading: number;
  current_reading: number;
  usage_kwh: number;
  rate_per_kwh: number;
  calculated_charge: number;
  amount_paid: number;
  payment_status: PaymentStatus;
  paid_date: string | null;
  remarks: string;
  created_at: string;
}

export type WaterAllocationMethod =
  | 'equal_occupied_rooms'
  | 'equal_all_rooms'
  | 'per_tenant'
  | 'manual';

export interface BhWaterAllocation {
  id: number;
  water_bill_id: number;
  room_id: number;
  tenant_id: number | null;
  room_number?: string;
  tenant_name?: string | null;
  allocated_amount: number;
  amount_paid: number;
  payment_status: PaymentStatus;
  paid_date: string | null;
}

export interface BhWaterBill {
  id: number;
  property_id: number;
  billing_month: string;
  total_amount: number;
  allocation_method: WaterAllocationMethod;
  bill_date: string;
  notes: string;
  created_at: string;
  allocations: BhWaterAllocation[];
}

export interface BhExpense {
  id: number;
  client_tx_id: string | null;
  property_id: number | null;
  property_name?: string | null;
  category: string;
  description: string;
  amount: number;
  expense_date: string;
  payment_method: string;
  remarks: string;
  created_at: string;
}

export interface BhBillPaymentSnapshot {
  payment_date: string;
  payment_method: string;
  reverted_at: string;
}

export interface BhBill {
  id: number;
  property_id: number | null;
  property_name?: string | null;
  category: 'Electricity' | 'Water' | 'Miscellaneous';
  description: string;
  amount: number;
  bill_date: string;
  due_date: string | null;
  status: 'Paid' | 'Unpaid';
  payment_date: string | null;
  payment_method: string;
  previous_payment_history: string; // JSON array of BhBillPaymentSnapshot
  remarks: string;
  created_at: string;
}

export interface WifiLocation {
  id: number;
  name: string;
  notes: string;
  is_archived: number;
  created_at: string;
  subscriber_count?: number;
  active_count?: number;
}

export type SubscriberStatus = 'Active' | 'Disconnected' | 'Suspended';

export interface WifiSubscriber {
  id: number;
  full_name: string;
  contact_number: string;
  address: string;
  location_id: number;
  location_name?: string;
  monthly_fee: number;
  installation_date: string;
  status: SubscriberStatus;
  remarks: string;
  is_archived: number;
  created_at: string;
}

export interface WifiCharge {
  id: number;
  subscriber_id: number;
  location_id: number;
  location_name?: string;
  subscriber_name?: string;
  billing_month: string;
  amount_due: number;
  due_date: string;
  created_at: string;
  amount_paid: number;
  remaining_balance: number;
  status: PaymentStatus;
}

export interface WifiPayment {
  id: number;
  client_tx_id: string | null;
  charge_id: number;
  subscriber_id: number;
  subscriber_name?: string;
  billing_month?: string;
  amount: number;
  payment_date: string;
  payment_method: string;
  remarks: string;
  created_at: string;
}

export interface PisonetBranch {
  id: number;
  name: string;
  address: string;
  operating_units: number;
  notes: string;
  is_archived: number;
  created_at: string;
}

export interface PisonetCollection {
  id: number;
  client_tx_id: string | null;
  branch_id: number;
  branch_name?: string;
  billing_month: string;
  operating_units: number;
  amount_collected: number;
  collection_date: string;
  remarks: string;
  created_at: string;
}

export interface PisonetExpense {
  id: number;
  client_tx_id: string | null;
  branch_id: number | null;
  branch_name?: string | null;
  category: string;
  description: string;
  amount: number;
  expense_date: string;
  payment_method: string;
  remarks: string;
  created_at: string;
}

export type OfflineTxType =
  | 'bh_rent_payment'
  | 'wifi_payment'
  | 'pisonet_collection'
  | 'bh_expense'
  | 'pisonet_expense';

export type OfflineSyncStatus = 'Pending Sync' | 'Syncing' | 'Synced' | 'Sync Failed';

export interface OfflineTransaction {
  client_tx_id: string;
  type: OfflineTxType;
  label: string;
  amount: number;
  payload: Record<string, unknown>;
  status: OfflineSyncStatus;
  error_message?: string;
  created_at: string;
  synced_at?: string;
}
