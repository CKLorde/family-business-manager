import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const CUSTOM_DB_PATH = process.env.DB_PATH?.trim();
const DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR?.trim() || 'data');
const DB_PATH = CUSTOM_DB_PATH ? path.resolve(CUSTOM_DB_PATH) : path.join(DATA_DIR, 'family_business.db');

const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, {recursive: true});
}

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!_db) {
    _db = new DatabaseSync(DB_PATH);
    _db.exec('PRAGMA journal_mode = WAL;');
    _db.exec('PRAGMA foreign_keys = ON;');
    initSchema(_db);
  }
  return _db;
}

export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn(db);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- MODULE 1: BOARDING HOUSE
    CREATE TABLE IF NOT EXISTS bh_properties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bh_rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES bh_properties(id),
      room_number TEXT NOT NULL,
      monthly_rate REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Vacant' CHECK (status IN ('Vacant', 'Occupied', 'Maintenance')),
      details TEXT NOT NULL DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bh_tenants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      contact TEXT NOT NULL DEFAULT '',
      property_id INTEGER NOT NULL REFERENCES bh_properties(id),
      room_id INTEGER REFERENCES bh_rooms(id),
      agreed_rent REAL NOT NULL DEFAULT 0,
      move_in_date TEXT NOT NULL,
      move_out_date TEXT,
      remarks TEXT NOT NULL DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bh_occupancy_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id INTEGER NOT NULL REFERENCES bh_tenants(id),
      property_id INTEGER NOT NULL REFERENCES bh_properties(id),
      room_id INTEGER REFERENCES bh_rooms(id),
      agreed_rent REAL NOT NULL DEFAULT 0,
      move_in_date TEXT NOT NULL,
      move_out_date TEXT,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bh_rent_charges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES bh_properties(id),
      room_id INTEGER NOT NULL REFERENCES bh_rooms(id),
      tenant_id INTEGER NOT NULL REFERENCES bh_tenants(id),
      billing_month TEXT NOT NULL,
      amount_due REAL NOT NULL,
      due_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bh_rent_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_tx_id TEXT UNIQUE,
      charge_id INTEGER NOT NULL REFERENCES bh_rent_charges(id),
      property_id INTEGER NOT NULL REFERENCES bh_properties(id),
      tenant_id INTEGER NOT NULL REFERENCES bh_tenants(id),
      amount REAL NOT NULL,
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bh_electricity_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES bh_properties(id),
      room_id INTEGER NOT NULL REFERENCES bh_rooms(id),
      reading_date TEXT NOT NULL,
      billing_month TEXT NOT NULL,
      previous_reading REAL NOT NULL,
      current_reading REAL NOT NULL,
      usage_kwh REAL NOT NULL,
      rate_per_kwh REAL NOT NULL,
      calculated_charge REAL NOT NULL,
      amount_paid REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK (payment_status IN ('Unpaid', 'Partial', 'Paid')),
      paid_date TEXT,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bh_water_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES bh_properties(id),
      billing_month TEXT NOT NULL,
      total_amount REAL NOT NULL,
      allocation_method TEXT NOT NULL CHECK (allocation_method IN ('equal_occupied_rooms', 'equal_all_rooms', 'per_tenant', 'manual')),
      bill_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bh_water_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      water_bill_id INTEGER NOT NULL REFERENCES bh_water_bills(id) ON DELETE CASCADE,
      room_id INTEGER NOT NULL REFERENCES bh_rooms(id),
      tenant_id INTEGER REFERENCES bh_tenants(id),
      allocated_amount REAL NOT NULL,
      amount_paid REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'Unpaid' CHECK (payment_status IN ('Unpaid', 'Partial', 'Paid')),
      paid_date TEXT
    );

    CREATE TABLE IF NOT EXISTS bh_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_tx_id TEXT UNIQUE,
      property_id INTEGER REFERENCES bh_properties(id),
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bh_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER REFERENCES bh_properties(id),
      category TEXT NOT NULL CHECK (category IN ('Electricity', 'Water', 'Miscellaneous')),
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      bill_date TEXT NOT NULL,
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'Unpaid' CHECK (status IN ('Paid', 'Unpaid')),
      payment_date TEXT,
      payment_method TEXT NOT NULL DEFAULT '',
      previous_payment_history TEXT NOT NULL DEFAULT '[]',
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- MODULE 2: WI-FI
    CREATE TABLE IF NOT EXISTS wifi_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wifi_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      contact_number TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      location_id INTEGER NOT NULL REFERENCES wifi_locations(id),
      monthly_fee REAL NOT NULL,
      installation_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Disconnected', 'Suspended')),
      remarks TEXT NOT NULL DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wifi_charges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subscriber_id INTEGER NOT NULL REFERENCES wifi_subscribers(id),
      location_id INTEGER NOT NULL REFERENCES wifi_locations(id),
      billing_month TEXT NOT NULL,
      amount_due REAL NOT NULL,
      due_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wifi_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_tx_id TEXT UNIQUE,
      charge_id INTEGER NOT NULL REFERENCES wifi_charges(id),
      subscriber_id INTEGER NOT NULL REFERENCES wifi_subscribers(id),
      amount REAL NOT NULL,
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- MODULE 3: PISO NET
    CREATE TABLE IF NOT EXISTS pisonet_branches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      operating_units INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pisonet_collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_tx_id TEXT UNIQUE,
      branch_id INTEGER NOT NULL REFERENCES pisonet_branches(id),
      billing_month TEXT NOT NULL,
      operating_units INTEGER NOT NULL,
      amount_collected REAL NOT NULL,
      collection_date TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(branch_id, billing_month)
    );

    CREATE TABLE IF NOT EXISTS pisonet_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_tx_id TEXT UNIQUE,
      branch_id INTEGER REFERENCES pisonet_branches(id),
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const upsertSetting = db.prepare(`
    INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)
  `);
  upsertSetting.run('app_title', 'Family Business Manager');
  upsertSetting.run('payment_methods', JSON.stringify(['Cash', 'GCash']));
}
