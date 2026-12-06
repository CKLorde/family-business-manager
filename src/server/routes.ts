import {Router, type NextFunction, type Request, type Response} from 'express';
import {getDb, withTransaction} from './db.ts';
import {
  attachSseClient,
  broadcastDataChange,
  getCurrentRevision,
  getScopeFromPath,
} from './syncEvents.ts';
import {
  allocateWaterBill,
  calculateElectricityUsageAndCharge,
  canDeleteElectricityReading,
  computeChargeStatus,
  computeRemainingBalance,
  roundCurrency,
} from '../lib/businessLogic.ts';
import type {WaterAllocationMethod} from '../types/business.ts';

function isValidDateStr(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
}

function isValidMonthStr(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}$/.test(v.trim());
}

function parsePositiveNumber(v: unknown, fieldName: string): number {
  const num = Number(v);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`${fieldName} must be a positive number.`);
  }
  return roundCurrency(num);
}

function parseNonNegativeNumber(v: unknown, fieldName: string): number {
  const num = Number(v);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`${fieldName} cannot be negative.`);
  }
  return roundCurrency(num);
}

function sendError(res: Response, err: unknown, status = 400) {
  const message = err instanceof Error ? err.message : 'Request failed.';
  res.status(status).json({error: message});
}

export function createApiRouter(): Router {
  const router = Router();

  // Notify all connected devices via SSE whenever any mutation succeeds
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          broadcastDataChange(getScopeFromPath(req.path));
        }
      });
    }
    next();
  });

  router.get('/events', (req: Request, res: Response) => {
    attachSseClient(req, res);
  });

  router.get('/sync/revision', (_req: Request, res: Response) => {
    res.json({revision: getCurrentRevision()});
  });

  // ---------------- SETTINGS ----------------
  router.get('/settings', (_req: Request, res: Response) => {
    try {
      const db = getDb();
      const rows = db.prepare('SELECT key, value FROM app_settings').all() as {
        key: string;
        value: string;
      }[];
      const map = new Map(rows.map((r) => [r.key, r.value]));
      let paymentMethods = ['Cash', 'GCash'];
      try {
        const parsed = JSON.parse(map.get('payment_methods') || '["Cash","GCash"]');
        if (Array.isArray(parsed) && parsed.length > 0) paymentMethods = parsed;
      } catch {
        // default
      }
      res.json({
        app_title: map.get('app_title') || 'Family Business Manager',
        payment_methods: paymentMethods,
      });
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.put('/settings', (req: Request, res: Response) => {
    try {
      const {app_title, payment_methods} = req.body ?? {};
      const db = getDb();
      if (app_title !== undefined) {
        const trimmed = String(app_title).trim();
        if (!trimmed) throw new Error('Application title cannot be empty.');
        db.prepare(
          `INSERT INTO app_settings (key, value, updated_at) VALUES ('app_title', ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
        ).run(trimmed);
      }
      if (payment_methods !== undefined) {
        if (!Array.isArray(payment_methods) || payment_methods.length === 0) {
          throw new Error('At least one payment method is required.');
        }
        const cleaned = Array.from(
          new Set(payment_methods.map((m) => String(m).trim()).filter(Boolean))
        );
        if (cleaned.length === 0) throw new Error('Payment methods cannot be empty.');
        db.prepare(
          `INSERT INTO app_settings (key, value, updated_at) VALUES ('payment_methods', ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
        ).run(JSON.stringify(cleaned));
      }
      const rows = db.prepare('SELECT key, value FROM app_settings').all() as {
        key: string;
        value: string;
      }[];
      const map = new Map(rows.map((r) => [r.key, r.value]));
      res.json({
        app_title: map.get('app_title') || 'Family Business Manager',
        payment_methods: JSON.parse(map.get('payment_methods') || '["Cash","GCash"]'),
      });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- BOARDING HOUSE: PROPERTIES ----------------
  router.get('/bh/properties', (req: Request, res: Response) => {
    try {
      const includeArchived = req.query.includeArchived === '1';
      const db = getDb();
      const sql = includeArchived
        ? 'SELECT * FROM bh_properties ORDER BY is_archived ASC, name ASC'
        : 'SELECT * FROM bh_properties WHERE is_archived = 0 ORDER BY name ASC';
      res.json(db.prepare(sql).all());
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/bh/properties', (req: Request, res: Response) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const address = String(req.body?.address ?? '').trim();
      const notes = String(req.body?.notes ?? '').trim();
      if (!name) throw new Error('Property name is required.');
      const db = getDb();
      const info = db
        .prepare('INSERT INTO bh_properties (name, address, notes) VALUES (?, ?, ?)')
        .run(name, address, notes);
      const created = db
        .prepare('SELECT * FROM bh_properties WHERE id = ?')
        .get(info.lastInsertRowid);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.put('/bh/properties/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const existing = db.prepare('SELECT * FROM bh_properties WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({error: 'Property not found.'});

      const name =
        req.body?.name !== undefined ? String(req.body.name).trim() : String(existing.name);
      if (!name) throw new Error('Property name is required.');
      const address =
        req.body?.address !== undefined
          ? String(req.body.address).trim()
          : String(existing.address);
      const notes =
        req.body?.notes !== undefined ? String(req.body.notes).trim() : String(existing.notes);
      const isArchived =
        req.body?.is_archived !== undefined
          ? req.body.is_archived
            ? 1
            : 0
          : Number(existing.is_archived);

      db.prepare(
        'UPDATE bh_properties SET name = ?, address = ?, notes = ?, is_archived = ? WHERE id = ?'
      ).run(name, address, notes, isArchived, id);
      res.json(db.prepare('SELECT * FROM bh_properties WHERE id = ?').get(id));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/bh/properties/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const roomCount = (
        db.prepare('SELECT COUNT(*) as c FROM bh_rooms WHERE property_id = ?').get(id) as {
          c: number;
        }
      ).c;
      const tenantCount = (
        db.prepare('SELECT COUNT(*) as c FROM bh_tenants WHERE property_id = ?').get(id) as {
          c: number;
        }
      ).c;
      if (roomCount > 0 || tenantCount > 0) {
        return res.status(409).json({
          error:
            'This property has existing rooms or tenant records. Archive it instead so financial and occupancy history is preserved.',
        });
      }
      db.prepare('DELETE FROM bh_properties WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- BOARDING HOUSE: ROOMS ----------------
  router.get('/bh/rooms', (req: Request, res: Response) => {
    try {
      const propertyId = req.query.propertyId ? Number(req.query.propertyId) : null;
      const includeArchived = req.query.includeArchived === '1';
      const db = getDb();
      const conditions: string[] = [];
      const params: (number | string)[] = [];
      if (propertyId) {
        conditions.push('r.property_id = ?');
        params.push(propertyId);
      }
      if (!includeArchived) {
        conditions.push('r.is_archived = 0');
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT r.*, p.name as property_name
           FROM bh_rooms r
           JOIN bh_properties p ON p.id = r.property_id
           ${where}
           ORDER BY r.is_archived ASC, r.room_number ASC`
        )
        .all(...params);
      res.json(rows);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/bh/rooms', (req: Request, res: Response) => {
    try {
      const propertyId = Number(req.body?.property_id);
      const roomNumber = String(req.body?.room_number ?? '').trim();
      const monthlyRate = parseNonNegativeNumber(req.body?.monthly_rate ?? 0, 'Monthly rate');
      const status = String(req.body?.status ?? 'Vacant');
      const details = String(req.body?.details ?? '').trim();
      if (!propertyId) throw new Error('Property is required.');
      if (!roomNumber) throw new Error('Room number or name is required.');
      if (!['Vacant', 'Occupied', 'Maintenance'].includes(status)) {
        throw new Error('Invalid room status.');
      }
      const db = getDb();
      const info = db
        .prepare(
          'INSERT INTO bh_rooms (property_id, room_number, monthly_rate, status, details) VALUES (?, ?, ?, ?, ?)'
        )
        .run(propertyId, roomNumber, monthlyRate, status, details);
      res.status(201).json(db.prepare('SELECT * FROM bh_rooms WHERE id = ?').get(info.lastInsertRowid));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.put('/bh/rooms/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const existing = db.prepare('SELECT * FROM bh_rooms WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({error: 'Room not found.'});

      const roomNumber =
        req.body?.room_number !== undefined
          ? String(req.body.room_number).trim()
          : String(existing.room_number);
      if (!roomNumber) throw new Error('Room number or name is required.');
      const monthlyRate =
        req.body?.monthly_rate !== undefined
          ? parseNonNegativeNumber(req.body.monthly_rate, 'Monthly rate')
          : Number(existing.monthly_rate);
      const status =
        req.body?.status !== undefined ? String(req.body.status) : String(existing.status);
      if (!['Vacant', 'Occupied', 'Maintenance'].includes(status)) {
        throw new Error('Invalid room status.');
      }
      const details =
        req.body?.details !== undefined ? String(req.body.details).trim() : String(existing.details);
      const isArchived =
        req.body?.is_archived !== undefined
          ? req.body.is_archived
            ? 1
            : 0
          : Number(existing.is_archived);

      db.prepare(
        'UPDATE bh_rooms SET room_number = ?, monthly_rate = ?, status = ?, details = ?, is_archived = ? WHERE id = ?'
      ).run(roomNumber, monthlyRate, status, details, isArchived, id);
      res.json(db.prepare('SELECT * FROM bh_rooms WHERE id = ?').get(id));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/bh/rooms/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const refs = [
        db.prepare('SELECT COUNT(*) as c FROM bh_tenants WHERE room_id = ?').get(id) as {c: number},
        db.prepare('SELECT COUNT(*) as c FROM bh_rent_charges WHERE room_id = ?').get(id) as {
          c: number;
        },
        db.prepare('SELECT COUNT(*) as c FROM bh_electricity_readings WHERE room_id = ?').get(
          id
        ) as {c: number},
        db.prepare('SELECT COUNT(*) as c FROM bh_water_allocations WHERE room_id = ?').get(id) as {
          c: number;
        },
      ];
      if (refs.some((r) => r.c > 0)) {
        return res.status(409).json({
          error:
            'This room has historical tenants, rent charges, or utility readings. Archive it instead to protect historical records.',
        });
      }
      db.prepare('DELETE FROM bh_rooms WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- BOARDING HOUSE: TENANTS & OCCUPANCY HISTORY ----------------
  router.get('/bh/tenants', (req: Request, res: Response) => {
    try {
      const propertyId = req.query.propertyId ? Number(req.query.propertyId) : null;
      const includeArchived = req.query.includeArchived === '1';
      const db = getDb();
      const conditions: string[] = [];
      const params: (number | string)[] = [];
      if (propertyId) {
        conditions.push('t.property_id = ?');
        params.push(propertyId);
      }
      if (!includeArchived) {
        conditions.push('t.is_archived = 0');
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT t.*, p.name as property_name, r.room_number as room_number
           FROM bh_tenants t
           JOIN bh_properties p ON p.id = t.property_id
           LEFT JOIN bh_rooms r ON r.id = t.room_id
           ${where}
           ORDER BY (t.move_out_date IS NULL OR t.move_out_date = '') DESC, t.full_name ASC`
        )
        .all(...params);
      res.json(rows);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.get('/bh/tenants/:id/history', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const history = db
        .prepare(
          `SELECT h.*, p.name as property_name, r.room_number as room_number
           FROM bh_occupancy_history h
           JOIN bh_properties p ON p.id = h.property_id
           LEFT JOIN bh_rooms r ON r.id = h.room_id
           WHERE h.tenant_id = ?
           ORDER BY h.move_in_date DESC, h.id DESC`
        )
        .all(id);
      const payments = db
        .prepare(
          `SELECT rp.*, c.billing_month, r.room_number
           FROM bh_rent_payments rp
           JOIN bh_rent_charges c ON c.id = rp.charge_id
           JOIN bh_rooms r ON r.id = c.room_id
           WHERE rp.tenant_id = ?
           ORDER BY rp.payment_date DESC, rp.id DESC`
        )
        .all(id);
      res.json({history, payments});
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  function syncRoomOccupancy(db: ReturnType<typeof getDb>, roomId: number | null) {
    if (!roomId) return;
    const activeCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM bh_tenants
           WHERE room_id = ? AND is_archived = 0 AND (move_out_date IS NULL OR move_out_date = '')`
        )
        .get(roomId) as {c: number}
    ).c;
    const room = db.prepare('SELECT status FROM bh_rooms WHERE id = ?').get(roomId) as
      | {status: string}
      | undefined;
    if (!room) return;
    if (activeCount > 0) {
      db.prepare("UPDATE bh_rooms SET status = 'Occupied' WHERE id = ?").run(roomId);
    } else if (room.status === 'Occupied') {
      db.prepare("UPDATE bh_rooms SET status = 'Vacant' WHERE id = ?").run(roomId);
    }
  }

  router.post('/bh/tenants', (req: Request, res: Response) => {
    try {
      const fullName = String(req.body?.full_name ?? '').trim();
      const contact = String(req.body?.contact ?? '').trim();
      const propertyId = Number(req.body?.property_id);
      const roomId = req.body?.room_id ? Number(req.body.room_id) : null;
      const agreedRent = parseNonNegativeNumber(req.body?.agreed_rent ?? 0, 'Agreed rent');
      const moveInDate = req.body?.move_in_date;
      const moveOutDateRaw = req.body?.move_out_date;
      const moveOutDate =
        moveOutDateRaw && String(moveOutDateRaw).trim() !== ''
          ? String(moveOutDateRaw).trim()
          : null;
      const remarks = String(req.body?.remarks ?? '').trim();

      if (!fullName) throw new Error('Tenant name is required.');
      if (!propertyId) throw new Error('Property is required.');
      if (!isValidDateStr(moveInDate)) throw new Error('Valid move-in date is required.');
      if (moveOutDate && !isValidDateStr(moveOutDate)) {
        throw new Error('Move-out date must be a valid calendar date.');
      }

      const created = withTransaction((db) => {
        const info = db
          .prepare(
            `INSERT INTO bh_tenants
             (full_name, contact, property_id, room_id, agreed_rent, move_in_date, move_out_date, remarks)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(fullName, contact, propertyId, roomId, agreedRent, moveInDate, moveOutDate, remarks);

        const tenantId = Number(info.lastInsertRowid);
        db.prepare(
          `INSERT INTO bh_occupancy_history
           (tenant_id, property_id, room_id, agreed_rent, move_in_date, move_out_date, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(tenantId, propertyId, roomId, agreedRent, moveInDate, moveOutDate, remarks);

        syncRoomOccupancy(db, roomId);
        return db
          .prepare(
            `SELECT t.*, p.name as property_name, r.room_number
             FROM bh_tenants t
             JOIN bh_properties p ON p.id = t.property_id
             LEFT JOIN bh_rooms r ON r.id = t.room_id
             WHERE t.id = ?`
          )
          .get(tenantId);
      });
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.put('/bh/tenants/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const updated = withTransaction((db) => {
        const existing = db.prepare('SELECT * FROM bh_tenants WHERE id = ?').get(id) as
          | Record<string, unknown>
          | undefined;
        if (!existing) throw new Error('Tenant not found.');

        const oldRoomId = existing.room_id ? Number(existing.room_id) : null;
        const fullName =
          req.body?.full_name !== undefined
            ? String(req.body.full_name).trim()
            : String(existing.full_name);
        if (!fullName) throw new Error('Tenant name is required.');

        const contact =
          req.body?.contact !== undefined
            ? String(req.body.contact).trim()
            : String(existing.contact);
        const propertyId =
          req.body?.property_id !== undefined
            ? Number(req.body.property_id)
            : Number(existing.property_id);
        const roomId =
          req.body?.room_id !== undefined
            ? req.body.room_id
              ? Number(req.body.room_id)
              : null
            : oldRoomId;
        const agreedRent =
          req.body?.agreed_rent !== undefined
            ? parseNonNegativeNumber(req.body.agreed_rent, 'Agreed rent')
            : Number(existing.agreed_rent);
        const moveInDate =
          req.body?.move_in_date !== undefined
            ? String(req.body.move_in_date).trim()
            : String(existing.move_in_date);
        if (!isValidDateStr(moveInDate)) throw new Error('Valid move-in date is required.');

        let moveOutDate = existing.move_out_date ? String(existing.move_out_date) : null;
        if (req.body?.move_out_date !== undefined) {
          const raw = String(req.body.move_out_date ?? '').trim();
          moveOutDate = raw === '' ? null : raw;
          if (moveOutDate && !isValidDateStr(moveOutDate)) {
            throw new Error('Invalid move-out date.');
          }
        }
        const remarks =
          req.body?.remarks !== undefined
            ? String(req.body.remarks).trim()
            : String(existing.remarks);
        const isArchived =
          req.body?.is_archived !== undefined
            ? req.body.is_archived
              ? 1
              : 0
            : Number(existing.is_archived);

        db.prepare(
          `UPDATE bh_tenants
           SET full_name = ?, contact = ?, property_id = ?, room_id = ?, agreed_rent = ?,
               move_in_date = ?, move_out_date = ?, remarks = ?, is_archived = ?
           WHERE id = ?`
        ).run(
          fullName,
          contact,
          propertyId,
          roomId,
          agreedRent,
          moveInDate,
          moveOutDate,
          remarks,
          isArchived,
          id
        );

        const roomChanged = oldRoomId !== roomId || Number(existing.property_id) !== propertyId;
        const returned = Boolean(existing.move_out_date) && !moveOutDate;

        if (roomChanged || returned) {
          // Close previous open history entry if any
          if (oldRoomId) {
            db.prepare(
              `UPDATE bh_occupancy_history
               SET move_out_date = COALESCE(move_out_date, ?)
               WHERE tenant_id = ? AND (move_out_date IS NULL OR move_out_date = '')`
            ).run(moveOutDate || moveInDate, id);
          }
          db.prepare(
            `INSERT INTO bh_occupancy_history
             (tenant_id, property_id, room_id, agreed_rent, move_in_date, move_out_date, remarks)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).run(id, propertyId, roomId, agreedRent, moveInDate, moveOutDate, remarks);
        } else {
          // Update latest history row's move_out_date / agreed_rent / remarks
          const latest = db
            .prepare(
              'SELECT id FROM bh_occupancy_history WHERE tenant_id = ? ORDER BY id DESC LIMIT 1'
            )
            .get(id) as {id: number} | undefined;
          if (latest) {
            db.prepare(
              `UPDATE bh_occupancy_history
               SET agreed_rent = ?, move_in_date = ?, move_out_date = ?, remarks = ?
               WHERE id = ?`
            ).run(agreedRent, moveInDate, moveOutDate, remarks, latest.id);
          }
        }

        syncRoomOccupancy(db, oldRoomId);
        syncRoomOccupancy(db, roomId);

        return db
          .prepare(
            `SELECT t.*, p.name as property_name, r.room_number
             FROM bh_tenants t
             JOIN bh_properties p ON p.id = t.property_id
             LEFT JOIN bh_rooms r ON r.id = t.room_id
             WHERE t.id = ?`
          )
          .get(id);
      });
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/bh/tenants/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const chargeCount = (
        db.prepare('SELECT COUNT(*) as c FROM bh_rent_charges WHERE tenant_id = ?').get(id) as {
          c: number;
        }
      ).c;
      const paymentCount = (
        db.prepare('SELECT COUNT(*) as c FROM bh_rent_payments WHERE tenant_id = ?').get(id) as {
          c: number;
        }
      ).c;
      if (chargeCount > 0 || paymentCount > 0) {
        return res.status(409).json({
          error:
            'This tenant has rent charges or payment records. Archive the tenant or set a move-out date instead so financial history is preserved.',
        });
      }
      withTransaction((tx) => {
        const tenant = tx.prepare('SELECT room_id FROM bh_tenants WHERE id = ?').get(id) as
          | {room_id: number | null}
          | undefined;
        tx.prepare('DELETE FROM bh_occupancy_history WHERE tenant_id = ?').run(id);
        tx.prepare('DELETE FROM bh_tenants WHERE id = ?').run(id);
        if (tenant?.room_id) syncRoomOccupancy(tx, tenant.room_id);
      });
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- BOARDING HOUSE: RENT CHARGES & PAYMENTS ----------------
  router.get('/bh/rent-charges', (req: Request, res: Response) => {
    try {
      const propertyId = req.query.propertyId ? Number(req.query.propertyId) : null;
      const billingMonth = req.query.month ? String(req.query.month) : null;
      const db = getDb();
      const conditions: string[] = [];
      const params: (number | string)[] = [];
      if (propertyId) {
        conditions.push('c.property_id = ?');
        params.push(propertyId);
      }
      if (billingMonth) {
        conditions.push('c.billing_month = ?');
        params.push(billingMonth);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT c.*, r.room_number, t.full_name as tenant_name,
             COALESCE((SELECT SUM(p.amount) FROM bh_rent_payments p WHERE p.charge_id = c.id), 0) as amount_paid
           FROM bh_rent_charges c
           JOIN bh_rooms r ON r.id = c.room_id
           JOIN bh_tenants t ON t.id = c.tenant_id
           ${where}
           ORDER BY c.billing_month DESC, r.room_number ASC`
        )
        .all(...params) as Array<Record<string, unknown>>;

      const enriched = rows.map((row) => {
        const due = Number(row.amount_due);
        const paid = roundCurrency(Number(row.amount_paid));
        return {
          ...row,
          amount_paid: paid,
          remaining_balance: computeRemainingBalance(due, paid),
          status: computeChargeStatus(due, paid),
        };
      });
      res.json(enriched);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/bh/rent-charges', (req: Request, res: Response) => {
    try {
      const {mode, property_id, tenant_id, room_id, billing_month, amount_due, due_date, notes} =
        req.body ?? {};
      if (!isValidMonthStr(billing_month)) throw new Error('Valid billing month (YYYY-MM) is required.');
      const dueDate = isValidDateStr(due_date) ? due_date : `${billing_month}-05`;

      if (mode === 'generate_property') {
        const propId = Number(property_id);
        if (!propId) throw new Error('Property is required.');
        const createdCount = withTransaction((db) => {
          const activeTenants = db
            .prepare(
              `SELECT id, room_id, agreed_rent FROM bh_tenants
               WHERE property_id = ? AND is_archived = 0 AND room_id IS NOT NULL
                 AND (move_out_date IS NULL OR move_out_date = '')`
            )
            .all(propId) as {id: number; room_id: number; agreed_rent: number}[];
          let count = 0;
          const checkDup = db.prepare(
            'SELECT id FROM bh_rent_charges WHERE tenant_id = ? AND billing_month = ?'
          );
          const insert = db.prepare(
            `INSERT INTO bh_rent_charges (property_id, room_id, tenant_id, billing_month, amount_due, due_date, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          );
          for (const t of activeTenants) {
            if (t.agreed_rent <= 0) continue;
            const exists = checkDup.get(t.id, billing_month);
            if (!exists) {
              insert.run(propId, t.room_id, t.id, billing_month, t.agreed_rent, dueDate, '');
              count++;
            }
          }
          return count;
        });
        return res.status(201).json({created: createdCount});
      }

      const propId = Number(property_id);
      const tenId = Number(tenant_id);
      const rmId = Number(room_id);
      const amount = parsePositiveNumber(amount_due, 'Amount due');
      if (!propId || !tenId || !rmId) {
        throw new Error('Property, room, and tenant are required.');
      }

      const db = getDb();
      const existing = db
        .prepare('SELECT id FROM bh_rent_charges WHERE tenant_id = ? AND billing_month = ?')
        .get(tenId, billing_month);
      if (existing) {
        return res
          .status(409)
          .json({error: 'A rent charge already exists for this tenant and billing month.'});
      }

      const info = db
        .prepare(
          `INSERT INTO bh_rent_charges (property_id, room_id, tenant_id, billing_month, amount_due, due_date, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(propId, rmId, tenId, billing_month, amount, dueDate, String(notes ?? '').trim());
      res
        .status(201)
        .json(db.prepare('SELECT * FROM bh_rent_charges WHERE id = ?').get(info.lastInsertRowid));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.get('/bh/rent-payments', (req: Request, res: Response) => {
    try {
      const propertyId = req.query.propertyId ? Number(req.query.propertyId) : null;
      const month = req.query.month ? String(req.query.month) : null;
      const db = getDb();
      const conditions: string[] = [];
      const params: (number | string)[] = [];
      if (propertyId) {
        conditions.push('rp.property_id = ?');
        params.push(propertyId);
      }
      if (month) {
        conditions.push('rp.payment_date LIKE ?');
        params.push(`${month}%`);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT rp.*, t.full_name as tenant_name, r.room_number, c.billing_month
           FROM bh_rent_payments rp
           JOIN bh_tenants t ON t.id = rp.tenant_id
           JOIN bh_rent_charges c ON c.id = rp.charge_id
           JOIN bh_rooms r ON r.id = c.room_id
           ${where}
           ORDER BY rp.payment_date DESC, rp.id DESC`
        )
        .all(...params);
      res.json(rows);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  function recordBhRentPaymentTx(body: Record<string, unknown>) {
    const clientTxId = body.client_tx_id ? String(body.client_tx_id).trim() : null;
    const chargeId = Number(body.charge_id);
    const amount = parsePositiveNumber(body.amount, 'Payment amount');
    const paymentDate = body.payment_date;
    const paymentMethod = String(body.payment_method ?? 'Cash').trim() || 'Cash';
    const remarks = String(body.remarks ?? '').trim();

    if (!chargeId) throw new Error('Rent charge is required.');
    if (!isValidDateStr(paymentDate)) throw new Error('Valid payment date is required.');

    return withTransaction((db) => {
      if (clientTxId) {
        const dup = db
          .prepare('SELECT * FROM bh_rent_payments WHERE client_tx_id = ?')
          .get(clientTxId);
        if (dup) return {payment: dup, deduplicated: true};
      }

      const charge = db.prepare('SELECT * FROM bh_rent_charges WHERE id = ?').get(chargeId) as
        | {id: number; property_id: number; tenant_id: number; amount_due: number}
        | undefined;
      if (!charge) throw new Error('Rent charge not found.');

      const paidRow = db
        .prepare('SELECT COALESCE(SUM(amount), 0) as paid FROM bh_rent_payments WHERE charge_id = ?')
        .get(chargeId) as {paid: number};
      const remaining = computeRemainingBalance(charge.amount_due, paidRow.paid);
      if (remaining <= 0) {
        throw new Error('This rent charge is already fully paid.');
      }
      if (amount > remaining + 0.001) {
        throw new Error(
          `Payment exceeds remaining balance of ₱${remaining.toFixed(2)}.`
        );
      }

      const info = db
        .prepare(
          `INSERT INTO bh_rent_payments
           (client_tx_id, charge_id, property_id, tenant_id, amount, payment_date, payment_method, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          clientTxId,
          chargeId,
          charge.property_id,
          charge.tenant_id,
          amount,
          paymentDate,
          paymentMethod,
          remarks
        );
      const payment = db
        .prepare('SELECT * FROM bh_rent_payments WHERE id = ?')
        .get(info.lastInsertRowid);
      return {payment, deduplicated: false};
    });
  }

  router.post('/bh/rent-payments', (req: Request, res: Response) => {
    try {
      const result = recordBhRentPaymentTx(req.body ?? {});
      res.status(result.deduplicated ? 200 : 201).json(result.payment);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- BOARDING HOUSE: ELECTRICITY ----------------
  router.get('/bh/electricity', (req: Request, res: Response) => {
    try {
      const propertyId = req.query.propertyId ? Number(req.query.propertyId) : null;
      const db = getDb();
      const sql = propertyId
        ? `SELECT e.*, r.room_number FROM bh_electricity_readings e
           JOIN bh_rooms r ON r.id = e.room_id
           WHERE e.property_id = ?
           ORDER BY e.reading_date DESC, e.id DESC`
        : `SELECT e.*, r.room_number FROM bh_electricity_readings e
           JOIN bh_rooms r ON r.id = e.room_id
           ORDER BY e.reading_date DESC, e.id DESC`;
      const rows = propertyId ? db.prepare(sql).all(propertyId) : db.prepare(sql).all();
      res.json(rows);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/bh/electricity', (req: Request, res: Response) => {
    try {
      const propertyId = Number(req.body?.property_id);
      const roomId = Number(req.body?.room_id);
      const readingDate = req.body?.reading_date;
      const billingMonth = req.body?.billing_month;
      const previousReading = parseNonNegativeNumber(
        req.body?.previous_reading ?? 0,
        'Previous reading'
      );
      const currentReading = parseNonNegativeNumber(
        req.body?.current_reading,
        'Current reading'
      );
      const ratePerKwh = parseNonNegativeNumber(req.body?.rate_per_kwh, 'Rate per kWh');
      const remarks = String(req.body?.remarks ?? '').trim();

      if (!propertyId || !roomId) throw new Error('Property and room are required.');
      if (!isValidDateStr(readingDate)) throw new Error('Valid reading date is required.');
      if (!isValidMonthStr(billingMonth)) throw new Error('Valid billing month is required.');

      const {usageKwh, calculatedCharge} = calculateElectricityUsageAndCharge(
        previousReading,
        currentReading,
        ratePerKwh
      );

      const db = getDb();
      const info = db
        .prepare(
          `INSERT INTO bh_electricity_readings
           (property_id, room_id, reading_date, billing_month, previous_reading, current_reading, usage_kwh, rate_per_kwh, calculated_charge, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          propertyId,
          roomId,
          readingDate,
          billingMonth,
          previousReading,
          currentReading,
          usageKwh,
          ratePerKwh,
          calculatedCharge,
          remarks
        );
      res.status(201).json(
        db
          .prepare(
            `SELECT e.*, r.room_number FROM bh_electricity_readings e
             JOIN bh_rooms r ON r.id = e.room_id WHERE e.id = ?`
          )
          .get(info.lastInsertRowid)
      );
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.post('/bh/electricity/:id/pay', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const amount = parsePositiveNumber(req.body?.amount, 'Payment amount');
      const paidDate = req.body?.paid_date;
      if (!isValidDateStr(paidDate)) throw new Error('Valid payment date is required.');

      const updated = withTransaction((db) => {
        const reading = db
          .prepare('SELECT * FROM bh_electricity_readings WHERE id = ?')
          .get(id) as {calculated_charge: number; amount_paid: number} | undefined;
        if (!reading) throw new Error('Electricity reading not found.');
        const newPaid = roundCurrency(Number(reading.amount_paid) + amount);
        if (newPaid > Number(reading.calculated_charge) + 0.001) {
          throw new Error('Payment exceeds the calculated electricity charge.');
        }
        const status = computeChargeStatus(reading.calculated_charge, newPaid);
        db.prepare(
          `UPDATE bh_electricity_readings
           SET amount_paid = ?, payment_status = ?, paid_date = ?
           WHERE id = ?`
        ).run(newPaid, status, paidDate, id);
        return db
          .prepare(
            `SELECT e.*, r.room_number FROM bh_electricity_readings e
             JOIN bh_rooms r ON r.id = e.room_id WHERE e.id = ?`
          )
          .get(id);
      });
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/bh/electricity/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const reading = db
        .prepare('SELECT id, amount_paid, payment_status FROM bh_electricity_readings WHERE id = ?')
        .get(id) as {id: number; amount_paid: number; payment_status: 'Unpaid' | 'Partial' | 'Paid'} | undefined;
      if (!reading) return res.status(404).json({error: 'Reading not found.'});

      const guard = canDeleteElectricityReading(reading);
      if (!guard.allowed) {
        return res.status(409).json({error: guard.reason});
      }
      db.prepare('DELETE FROM bh_electricity_readings WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- BOARDING HOUSE: WATER ----------------
  router.get('/bh/water', (req: Request, res: Response) => {
    try {
      const propertyId = req.query.propertyId ? Number(req.query.propertyId) : null;
      const db = getDb();
      const bills = (
        propertyId
          ? db
              .prepare(
                'SELECT * FROM bh_water_bills WHERE property_id = ? ORDER BY billing_month DESC, id DESC'
              )
              .all(propertyId)
          : db.prepare('SELECT * FROM bh_water_bills ORDER BY billing_month DESC, id DESC').all()
      ) as Record<string, unknown>[];

      const getAllocs = db.prepare(
        `SELECT a.*, r.room_number, t.full_name as tenant_name
         FROM bh_water_allocations a
         JOIN bh_rooms r ON r.id = a.room_id
         LEFT JOIN bh_tenants t ON t.id = a.tenant_id
         WHERE a.water_bill_id = ?
         ORDER BY r.room_number ASC`
      );
      const enriched = bills.map((b) => ({
        ...b,
        allocations: getAllocs.all(Number(b.id)),
      }));
      res.json(enriched);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/bh/water', (req: Request, res: Response) => {
    try {
      const propertyId = Number(req.body?.property_id);
      const billingMonth = req.body?.billing_month;
      const totalAmount = parsePositiveNumber(req.body?.total_amount, 'Total water bill');
      const allocationMethod = String(req.body?.allocation_method ?? 'equal_occupied_rooms') as WaterAllocationMethod;
      const billDate = req.body?.bill_date;
      const notes = String(req.body?.notes ?? '').trim();
      const manualEntries = req.body?.manual_entries;

      if (!propertyId) throw new Error('Property is required.');
      if (!isValidMonthStr(billingMonth)) throw new Error('Valid billing month is required.');
      if (!isValidDateStr(billDate)) throw new Error('Valid bill date is required.');
      if (
        !['equal_occupied_rooms', 'equal_all_rooms', 'per_tenant', 'manual'].includes(
          allocationMethod
        )
      ) {
        throw new Error('Invalid water allocation method.');
      }

      const created = withTransaction((db) => {
        const rooms = db
          .prepare('SELECT id, status, is_archived FROM bh_rooms WHERE property_id = ?')
          .all(propertyId) as {id: number; status: 'Vacant' | 'Occupied' | 'Maintenance'; is_archived: number}[];
        const tenants = db
          .prepare(
            'SELECT id, room_id, move_out_date, is_archived FROM bh_tenants WHERE property_id = ?'
          )
          .all(propertyId) as {
          id: number;
          room_id: number | null;
          move_out_date: string | null;
          is_archived: number;
        }[];

        const allocations = allocateWaterBill(
          totalAmount,
          allocationMethod,
          rooms,
          tenants,
          manualEntries
        );

        const billInfo = db
          .prepare(
            `INSERT INTO bh_water_bills (property_id, billing_month, total_amount, allocation_method, bill_date, notes)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(propertyId, billingMonth, totalAmount, allocationMethod, billDate, notes);
        const billId = Number(billInfo.lastInsertRowid);

        const insertAlloc = db.prepare(
          `INSERT INTO bh_water_allocations (water_bill_id, room_id, tenant_id, allocated_amount)
           VALUES (?, ?, ?, ?)`
        );
        for (const a of allocations) {
          insertAlloc.run(billId, a.room_id, a.tenant_id, a.allocated_amount);
        }

        const bill = db.prepare('SELECT * FROM bh_water_bills WHERE id = ?').get(billId) as Record<
          string,
          unknown
        >;
        const allocRows = db
          .prepare(
            `SELECT a.*, r.room_number, t.full_name as tenant_name
             FROM bh_water_allocations a
             JOIN bh_rooms r ON r.id = a.room_id
             LEFT JOIN bh_tenants t ON t.id = a.tenant_id
             WHERE a.water_bill_id = ?`
          )
          .all(billId);
        return {...bill, allocations: allocRows};
      });
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.post('/bh/water/allocations/:id/pay', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const amount = parsePositiveNumber(req.body?.amount, 'Payment amount');
      const paidDate = req.body?.paid_date;
      if (!isValidDateStr(paidDate)) throw new Error('Valid payment date is required.');

      const updated = withTransaction((db) => {
        const alloc = db.prepare('SELECT * FROM bh_water_allocations WHERE id = ?').get(id) as
          | {allocated_amount: number; amount_paid: number}
          | undefined;
        if (!alloc) throw new Error('Water allocation not found.');
        const newPaid = roundCurrency(Number(alloc.amount_paid) + amount);
        if (newPaid > Number(alloc.allocated_amount) + 0.001) {
          throw new Error('Payment exceeds allocated water amount.');
        }
        const status = computeChargeStatus(alloc.allocated_amount, newPaid);
        db.prepare(
          'UPDATE bh_water_allocations SET amount_paid = ?, payment_status = ?, paid_date = ? WHERE id = ?'
        ).run(newPaid, status, paidDate, id);
        return db.prepare('SELECT * FROM bh_water_allocations WHERE id = ?').get(id);
      });
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/bh/water/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const paidCount = (
        db
          .prepare(
            'SELECT COUNT(*) as c FROM bh_water_allocations WHERE water_bill_id = ? AND amount_paid > 0'
          )
          .get(id) as {c: number}
      ).c;
      if (paidCount > 0) {
        return res.status(409).json({
          error: 'Cannot delete a water bill allocation that already has recorded payments.',
        });
      }
      db.prepare('DELETE FROM bh_water_bills WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- BOARDING HOUSE: EXPENSES ----------------
  router.get('/bh/expenses', (req: Request, res: Response) => {
    try {
      const propertyId = req.query.propertyId ? Number(req.query.propertyId) : null;
      const db = getDb();
      const sql = propertyId
        ? `SELECT e.*, p.name as property_name FROM bh_expenses e
           LEFT JOIN bh_properties p ON p.id = e.property_id
           WHERE (e.property_id = ? OR e.property_id IS NULL)
           ORDER BY e.expense_date DESC, e.id DESC`
        : `SELECT e.*, p.name as property_name FROM bh_expenses e
           LEFT JOIN bh_properties p ON p.id = e.property_id
           ORDER BY e.expense_date DESC, e.id DESC`;
      res.json(propertyId ? db.prepare(sql).all(propertyId) : db.prepare(sql).all());
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  function recordBhExpenseTx(body: Record<string, unknown>) {
    const clientTxId = body.client_tx_id ? String(body.client_tx_id).trim() : null;
    const propertyId = body.property_id ? Number(body.property_id) : null;
    const category = String(body.category ?? '').trim();
    const description = String(body.description ?? '').trim();
    const amount = parsePositiveNumber(body.amount, 'Expense amount');
    const expenseDate = body.expense_date;
    const paymentMethod = String(body.payment_method ?? 'Cash').trim() || 'Cash';
    const remarks = String(body.remarks ?? '').trim();

    if (!category) throw new Error('Category is required.');
    if (!description) throw new Error('Description is required.');
    if (!isValidDateStr(expenseDate)) throw new Error('Valid expense date is required.');

    return withTransaction((db) => {
      if (clientTxId) {
        const dup = db
          .prepare('SELECT * FROM bh_expenses WHERE client_tx_id = ?')
          .get(clientTxId);
        if (dup) return {expense: dup, deduplicated: true};
      }
      const info = db
        .prepare(
          `INSERT INTO bh_expenses (client_tx_id, property_id, category, description, amount, expense_date, payment_method, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          clientTxId,
          propertyId,
          category,
          description,
          amount,
          expenseDate,
          paymentMethod,
          remarks
        );
      const expense = db
        .prepare('SELECT * FROM bh_expenses WHERE id = ?')
        .get(info.lastInsertRowid);
      return {expense, deduplicated: false};
    });
  }

  router.post('/bh/expenses', (req: Request, res: Response) => {
    try {
      const result = recordBhExpenseTx(req.body ?? {});
      res.status(result.deduplicated ? 200 : 201).json(result.expense);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.put('/bh/expenses/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const existing = db.prepare('SELECT * FROM bh_expenses WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({error: 'Expense not found.'});

      const propertyId =
        req.body?.property_id !== undefined
          ? req.body.property_id
            ? Number(req.body.property_id)
            : null
          : (existing.property_id as number | null);
      const category =
        req.body?.category !== undefined
          ? String(req.body.category).trim()
          : String(existing.category);
      const description =
        req.body?.description !== undefined
          ? String(req.body.description).trim()
          : String(existing.description);
      const amount =
        req.body?.amount !== undefined
          ? parsePositiveNumber(req.body.amount, 'Amount')
          : Number(existing.amount);
      const expenseDate =
        req.body?.expense_date !== undefined
          ? String(req.body.expense_date).trim()
          : String(existing.expense_date);
      if (!isValidDateStr(expenseDate)) throw new Error('Valid expense date is required.');
      const paymentMethod =
        req.body?.payment_method !== undefined
          ? String(req.body.payment_method).trim()
          : String(existing.payment_method);
      const remarks =
        req.body?.remarks !== undefined
          ? String(req.body.remarks).trim()
          : String(existing.remarks);

      db.prepare(
        `UPDATE bh_expenses
         SET property_id = ?, category = ?, description = ?, amount = ?, expense_date = ?, payment_method = ?, remarks = ?
         WHERE id = ?`
      ).run(propertyId, category, description, amount, expenseDate, paymentMethod, remarks, id);
      res.json(db.prepare('SELECT * FROM bh_expenses WHERE id = ?').get(id));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/bh/expenses/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      getDb().prepare('DELETE FROM bh_expenses WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- BOARDING HOUSE: BILLS ----------------
  router.get('/bh/bills', (req: Request, res: Response) => {
    try {
      const propertyId = req.query.propertyId ? Number(req.query.propertyId) : null;
      const db = getDb();
      const sql = propertyId
        ? `SELECT b.*, p.name as property_name FROM bh_bills b
           LEFT JOIN bh_properties p ON p.id = b.property_id
           WHERE (b.property_id = ? OR b.property_id IS NULL)
           ORDER BY b.bill_date DESC, b.id DESC`
        : `SELECT b.*, p.name as property_name FROM bh_bills b
           LEFT JOIN bh_properties p ON p.id = b.property_id
           ORDER BY b.bill_date DESC, b.id DESC`;
      res.json(propertyId ? db.prepare(sql).all(propertyId) : db.prepare(sql).all());
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/bh/bills', (req: Request, res: Response) => {
    try {
      const propertyId = req.body?.property_id ? Number(req.body.property_id) : null;
      const category = String(req.body?.category ?? '').trim();
      const description = String(req.body?.description ?? '').trim();
      const amount = parsePositiveNumber(req.body?.amount, 'Bill amount');
      const billDate = req.body?.bill_date;
      const dueDateRaw = req.body?.due_date;
      const dueDate = dueDateRaw && String(dueDateRaw).trim() !== '' ? String(dueDateRaw).trim() : null;
      const status = String(req.body?.status ?? 'Unpaid');
      const paymentDateRaw = req.body?.payment_date;
      let paymentDate: string | null =
        paymentDateRaw && String(paymentDateRaw).trim() !== ''
          ? String(paymentDateRaw).trim()
          : null;
      const paymentMethod = String(req.body?.payment_method ?? '').trim();
      const remarks = String(req.body?.remarks ?? '').trim();

      if (!['Electricity', 'Water', 'Miscellaneous'].includes(category)) {
        throw new Error('Bill category must be Electricity, Water, or Miscellaneous.');
      }
      if (!description) throw new Error('Description / provider is required.');
      if (!isValidDateStr(billDate)) throw new Error('Valid bill date is required.');
      if (dueDate && !isValidDateStr(dueDate)) throw new Error('Invalid due date.');
      if (!['Paid', 'Unpaid'].includes(status)) throw new Error('Invalid bill status.');
      if (status === 'Paid') {
        if (!paymentDate) paymentDate = billDate;
        if (!isValidDateStr(paymentDate)) throw new Error('Valid payment date is required.');
      } else {
        paymentDate = null;
      }

      const db = getDb();
      const info = db
        .prepare(
          `INSERT INTO bh_bills
           (property_id, category, description, amount, bill_date, due_date, status, payment_date, payment_method, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          propertyId,
          category,
          description,
          amount,
          billDate,
          dueDate,
          status,
          paymentDate,
          paymentMethod,
          remarks
        );
      res.status(201).json(db.prepare('SELECT * FROM bh_bills WHERE id = ?').get(info.lastInsertRowid));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.put('/bh/bills/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const existing = db.prepare('SELECT * FROM bh_bills WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({error: 'Bill not found.'});

      const propertyId =
        req.body?.property_id !== undefined
          ? req.body.property_id
            ? Number(req.body.property_id)
            : null
          : (existing.property_id as number | null);
      const category =
        req.body?.category !== undefined
          ? String(req.body.category).trim()
          : String(existing.category);
      const description =
        req.body?.description !== undefined
          ? String(req.body.description).trim()
          : String(existing.description);
      const amount =
        req.body?.amount !== undefined
          ? parsePositiveNumber(req.body.amount, 'Amount')
          : Number(existing.amount);
      const billDate =
        req.body?.bill_date !== undefined
          ? String(req.body.bill_date).trim()
          : String(existing.bill_date);
      if (!isValidDateStr(billDate)) throw new Error('Valid bill date is required.');

      let dueDate = existing.due_date ? String(existing.due_date) : null;
      if (req.body?.due_date !== undefined) {
        const raw = String(req.body.due_date ?? '').trim();
        dueDate = raw === '' ? null : raw;
        if (dueDate && !isValidDateStr(dueDate)) throw new Error('Invalid due date.');
      }

      const newStatus =
        req.body?.status !== undefined ? String(req.body.status) : String(existing.status);
      if (!['Paid', 'Unpaid'].includes(newStatus)) throw new Error('Invalid bill status.');

      let paymentDate = existing.payment_date ? String(existing.payment_date) : null;
      let paymentMethod =
        req.body?.payment_method !== undefined
          ? String(req.body.payment_method).trim()
          : String(existing.payment_method);
      let prevHistory: unknown[] = [];
      try {
        prevHistory = JSON.parse(String(existing.previous_payment_history || '[]'));
      } catch {
        prevHistory = [];
      }

      if (existing.status === 'Paid' && newStatus === 'Unpaid') {
        // Preserve previous payment info rather than discarding it
        if (existing.payment_date || existing.payment_method) {
          prevHistory.push({
            payment_date: existing.payment_date,
            payment_method: existing.payment_method || 'Unspecified',
            reverted_at: new Date().toISOString().slice(0, 10),
          });
        }
        paymentDate = null;
      } else if (newStatus === 'Paid') {
        const reqPayDate =
          req.body?.payment_date !== undefined
            ? String(req.body.payment_date ?? '').trim()
            : paymentDate;
        if (!reqPayDate || !isValidDateStr(reqPayDate)) {
          throw new Error('Payment date is required when marking a bill Paid.');
        }
        paymentDate = reqPayDate;
      }

      const remarks =
        req.body?.remarks !== undefined
          ? String(req.body.remarks).trim()
          : String(existing.remarks);

      db.prepare(
        `UPDATE bh_bills
         SET property_id = ?, category = ?, description = ?, amount = ?, bill_date = ?,
             due_date = ?, status = ?, payment_date = ?, payment_method = ?,
             previous_payment_history = ?, remarks = ?
         WHERE id = ?`
      ).run(
        propertyId,
        category,
        description,
        amount,
        billDate,
        dueDate,
        newStatus,
        paymentDate,
        paymentMethod,
        JSON.stringify(prevHistory),
        remarks,
        id
      );
      res.json(db.prepare('SELECT * FROM bh_bills WHERE id = ?').get(id));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/bh/bills/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      getDb().prepare('DELETE FROM bh_bills WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- WI-FI: LOCATIONS ----------------
  router.get('/wifi/locations', (req: Request, res: Response) => {
    try {
      const includeArchived = req.query.includeArchived === '1';
      const db = getDb();
      const where = includeArchived ? '' : 'WHERE l.is_archived = 0';
      const rows = db
        .prepare(
          `SELECT l.*,
             (SELECT COUNT(*) FROM wifi_subscribers s WHERE s.location_id = l.id AND s.is_archived = 0) as subscriber_count,
             (SELECT COUNT(*) FROM wifi_subscribers s WHERE s.location_id = l.id AND s.is_archived = 0 AND s.status = 'Active') as active_count
           FROM wifi_locations l
           ${where}
           ORDER BY l.is_archived ASC, l.name ASC`
        )
        .all();
      res.json(rows);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/wifi/locations', (req: Request, res: Response) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const notes = String(req.body?.notes ?? '').trim();
      if (!name) throw new Error('Location name is required.');
      const db = getDb();
      const info = db
        .prepare('INSERT INTO wifi_locations (name, notes) VALUES (?, ?)')
        .run(name, notes);
      res
        .status(201)
        .json(db.prepare('SELECT * FROM wifi_locations WHERE id = ?').get(info.lastInsertRowid));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.put('/wifi/locations/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const existing = db.prepare('SELECT * FROM wifi_locations WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({error: 'Location not found.'});

      const name =
        req.body?.name !== undefined ? String(req.body.name).trim() : String(existing.name);
      if (!name) throw new Error('Location name is required.');
      const notes =
        req.body?.notes !== undefined ? String(req.body.notes).trim() : String(existing.notes);
      const isArchived =
        req.body?.is_archived !== undefined
          ? req.body.is_archived
            ? 1
            : 0
          : Number(existing.is_archived);
      db.prepare('UPDATE wifi_locations SET name = ?, notes = ?, is_archived = ? WHERE id = ?').run(
        name,
        notes,
        isArchived,
        id
      );
      res.json(db.prepare('SELECT * FROM wifi_locations WHERE id = ?').get(id));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/wifi/locations/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const subs = (
        db.prepare('SELECT COUNT(*) as c FROM wifi_subscribers WHERE location_id = ?').get(id) as {
          c: number;
        }
      ).c;
      if (subs > 0) {
        return res.status(409).json({
          error: 'This location has subscribers. Archive it instead to keep billing history intact.',
        });
      }
      db.prepare('DELETE FROM wifi_locations WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- WI-FI: SUBSCRIBERS ----------------
  router.get('/wifi/subscribers', (req: Request, res: Response) => {
    try {
      const locationId = req.query.locationId ? Number(req.query.locationId) : null;
      const includeArchived = req.query.includeArchived === '1';
      const db = getDb();
      const conditions: string[] = [];
      const params: (number | string)[] = [];
      if (locationId) {
        conditions.push('s.location_id = ?');
        params.push(locationId);
      }
      if (!includeArchived) {
        conditions.push('s.is_archived = 0');
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT s.*, l.name as location_name
           FROM wifi_subscribers s
           JOIN wifi_locations l ON l.id = s.location_id
           ${where}
           ORDER BY s.full_name ASC`
        )
        .all(...params);
      res.json(rows);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/wifi/subscribers', (req: Request, res: Response) => {
    try {
      const fullName = String(req.body?.full_name ?? '').trim();
      const contactNumber = String(req.body?.contact_number ?? '').trim();
      const address = String(req.body?.address ?? '').trim();
      const locationId = Number(req.body?.location_id);
      const monthlyFee = parsePositiveNumber(req.body?.monthly_fee, 'Monthly subscription fee');
      const installationDate = req.body?.installation_date;
      const status = String(req.body?.status ?? 'Active');
      const remarks = String(req.body?.remarks ?? '').trim();

      if (!fullName) throw new Error('Subscriber name is required.');
      if (!locationId) throw new Error('Location / barangay is required.');
      if (!isValidDateStr(installationDate)) throw new Error('Valid installation date is required.');
      if (!['Active', 'Disconnected', 'Suspended'].includes(status)) {
        throw new Error('Invalid connection status.');
      }

      const db = getDb();
      const info = db
        .prepare(
          `INSERT INTO wifi_subscribers
           (full_name, contact_number, address, location_id, monthly_fee, installation_date, status, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          fullName,
          contactNumber,
          address,
          locationId,
          monthlyFee,
          installationDate,
          status,
          remarks
        );
      res.status(201).json(
        db
          .prepare(
            `SELECT s.*, l.name as location_name FROM wifi_subscribers s
             JOIN wifi_locations l ON l.id = s.location_id WHERE s.id = ?`
          )
          .get(info.lastInsertRowid)
      );
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.put('/wifi/subscribers/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const existing = db.prepare('SELECT * FROM wifi_subscribers WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({error: 'Subscriber not found.'});

      const fullName =
        req.body?.full_name !== undefined
          ? String(req.body.full_name).trim()
          : String(existing.full_name);
      if (!fullName) throw new Error('Subscriber name is required.');
      const contactNumber =
        req.body?.contact_number !== undefined
          ? String(req.body.contact_number).trim()
          : String(existing.contact_number);
      const address =
        req.body?.address !== undefined ? String(req.body.address).trim() : String(existing.address);
      const locationId =
        req.body?.location_id !== undefined
          ? Number(req.body.location_id)
          : Number(existing.location_id);
      const monthlyFee =
        req.body?.monthly_fee !== undefined
          ? parsePositiveNumber(req.body.monthly_fee, 'Monthly fee')
          : Number(existing.monthly_fee);
      const installationDate =
        req.body?.installation_date !== undefined
          ? String(req.body.installation_date).trim()
          : String(existing.installation_date);
      if (!isValidDateStr(installationDate)) throw new Error('Invalid installation date.');
      const status =
        req.body?.status !== undefined ? String(req.body.status) : String(existing.status);
      if (!['Active', 'Disconnected', 'Suspended'].includes(status)) {
        throw new Error('Invalid connection status.');
      }
      const remarks =
        req.body?.remarks !== undefined ? String(req.body.remarks).trim() : String(existing.remarks);
      const isArchived =
        req.body?.is_archived !== undefined
          ? req.body.is_archived
            ? 1
            : 0
          : Number(existing.is_archived);

      db.prepare(
        `UPDATE wifi_subscribers
         SET full_name = ?, contact_number = ?, address = ?, location_id = ?, monthly_fee = ?,
             installation_date = ?, status = ?, remarks = ?, is_archived = ?
         WHERE id = ?`
      ).run(
        fullName,
        contactNumber,
        address,
        locationId,
        monthlyFee,
        installationDate,
        status,
        remarks,
        isArchived,
        id
      );
      res.json(
        db
          .prepare(
            `SELECT s.*, l.name as location_name FROM wifi_subscribers s
             JOIN wifi_locations l ON l.id = s.location_id WHERE s.id = ?`
          )
          .get(id)
      );
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/wifi/subscribers/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const charges = (
        db.prepare('SELECT COUNT(*) as c FROM wifi_charges WHERE subscriber_id = ?').get(id) as {
          c: number;
        }
      ).c;
      if (charges > 0) {
        return res.status(409).json({
          error:
            'This subscriber has billing history. Archive them instead so historical records are preserved.',
        });
      }
      db.prepare('DELETE FROM wifi_subscribers WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- WI-FI: BILLING & PAYMENTS ----------------
  router.get('/wifi/charges', (req: Request, res: Response) => {
    try {
      const locationId = req.query.locationId ? Number(req.query.locationId) : null;
      const month = req.query.month ? String(req.query.month) : null;
      const db = getDb();
      const conditions: string[] = [];
      const params: (number | string)[] = [];
      if (locationId) {
        conditions.push('c.location_id = ?');
        params.push(locationId);
      }
      if (month) {
        conditions.push('c.billing_month = ?');
        params.push(month);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT c.*, s.full_name as subscriber_name, l.name as location_name,
             COALESCE((SELECT SUM(p.amount) FROM wifi_payments p WHERE p.charge_id = c.id), 0) as amount_paid
           FROM wifi_charges c
           JOIN wifi_subscribers s ON s.id = c.subscriber_id
           JOIN wifi_locations l ON l.id = c.location_id
           ${where}
           ORDER BY c.billing_month DESC, s.full_name ASC`
        )
        .all(...params) as Array<Record<string, unknown>>;

      res.json(
        rows.map((r) => {
          const due = Number(r.amount_due);
          const paid = roundCurrency(Number(r.amount_paid));
          return {
            ...r,
            amount_paid: paid,
            remaining_balance: computeRemainingBalance(due, paid),
            status: computeChargeStatus(due, paid),
          };
        })
      );
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/wifi/charges', (req: Request, res: Response) => {
    try {
      const {mode, location_id, subscriber_id, billing_month, amount_due, due_date} =
        req.body ?? {};
      if (!isValidMonthStr(billing_month)) throw new Error('Valid billing month (YYYY-MM) is required.');
      const dueDate = isValidDateStr(due_date) ? due_date : `${billing_month}-05`;

      if (mode === 'generate_monthly') {
        const locId = location_id ? Number(location_id) : null;
        const created = withTransaction((db) => {
          const subs = (
            locId
              ? db
                  .prepare(
                    `SELECT id, location_id, monthly_fee FROM wifi_subscribers
                     WHERE location_id = ? AND status = 'Active' AND is_archived = 0`
                  )
                  .all(locId)
              : db
                  .prepare(
                    `SELECT id, location_id, monthly_fee FROM wifi_subscribers
                     WHERE status = 'Active' AND is_archived = 0`
                  )
                  .all()
          ) as {id: number; location_id: number; monthly_fee: number}[];
          const checkDup = db.prepare(
            'SELECT id FROM wifi_charges WHERE subscriber_id = ? AND billing_month = ?'
          );
          const insert = db.prepare(
            `INSERT INTO wifi_charges (subscriber_id, location_id, billing_month, amount_due, due_date)
             VALUES (?, ?, ?, ?, ?)`
          );
          let count = 0;
          for (const s of subs) {
            if (!checkDup.get(s.id, billing_month)) {
              insert.run(s.id, s.location_id, billing_month, s.monthly_fee, dueDate);
              count++;
            }
          }
          return count;
        });
        return res.status(201).json({created});
      }

      const subId = Number(subscriber_id);
      if (!subId) throw new Error('Subscriber is required.');
      const db = getDb();
      const sub = db
        .prepare('SELECT id, location_id, monthly_fee FROM wifi_subscribers WHERE id = ?')
        .get(subId) as {id: number; location_id: number; monthly_fee: number} | undefined;
      if (!sub) throw new Error('Subscriber not found.');

      const dup = db
        .prepare('SELECT id FROM wifi_charges WHERE subscriber_id = ? AND billing_month = ?')
        .get(subId, billing_month);
      if (dup) {
        return res
          .status(409)
          .json({error: 'A charge already exists for this subscriber and billing month.'});
      }
      const amount = amount_due !== undefined
        ? parsePositiveNumber(amount_due, 'Amount due')
        : sub.monthly_fee;
      const info = db
        .prepare(
          `INSERT INTO wifi_charges (subscriber_id, location_id, billing_month, amount_due, due_date)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(subId, sub.location_id, billing_month, amount, dueDate);
      res.status(201).json(db.prepare('SELECT * FROM wifi_charges WHERE id = ?').get(info.lastInsertRowid));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.get('/wifi/payments', (req: Request, res: Response) => {
    try {
      const locationId = req.query.locationId ? Number(req.query.locationId) : null;
      const month = req.query.month ? String(req.query.month) : null;
      const db = getDb();
      const conditions: string[] = [];
      const params: (number | string)[] = [];
      if (locationId) {
        conditions.push('c.location_id = ?');
        params.push(locationId);
      }
      if (month) {
        conditions.push('p.payment_date LIKE ?');
        params.push(`${month}%`);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(
          `SELECT p.*, s.full_name as subscriber_name, c.billing_month, l.name as location_name
           FROM wifi_payments p
           JOIN wifi_subscribers s ON s.id = p.subscriber_id
           JOIN wifi_charges c ON c.id = p.charge_id
           JOIN wifi_locations l ON l.id = c.location_id
           ${where}
           ORDER BY p.payment_date DESC, p.id DESC`
        )
        .all(...params);
      res.json(rows);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  function recordWifiPaymentTx(body: Record<string, unknown>) {
    const clientTxId = body.client_tx_id ? String(body.client_tx_id).trim() : null;
    const chargeId = Number(body.charge_id);
    const amount = parsePositiveNumber(body.amount, 'Payment amount');
    const paymentDate = body.payment_date;
    const paymentMethod = String(body.payment_method ?? 'Cash').trim() || 'Cash';
    const remarks = String(body.remarks ?? '').trim();

    if (!chargeId) throw new Error('Wi-Fi charge is required.');
    if (!isValidDateStr(paymentDate)) throw new Error('Valid payment date is required.');

    return withTransaction((db) => {
      if (clientTxId) {
        const dup = db
          .prepare('SELECT * FROM wifi_payments WHERE client_tx_id = ?')
          .get(clientTxId);
        if (dup) return {payment: dup, deduplicated: true};
      }

      const charge = db.prepare('SELECT * FROM wifi_charges WHERE id = ?').get(chargeId) as
        | {id: number; subscriber_id: number; amount_due: number}
        | undefined;
      if (!charge) throw new Error('Wi-Fi charge not found.');

      const paidRow = db
        .prepare('SELECT COALESCE(SUM(amount), 0) as paid FROM wifi_payments WHERE charge_id = ?')
        .get(chargeId) as {paid: number};
      const remaining = computeRemainingBalance(charge.amount_due, paidRow.paid);
      if (remaining <= 0) throw new Error('This Wi-Fi charge is already fully paid.');
      if (amount > remaining + 0.001) {
        throw new Error(`Payment exceeds remaining balance of ₱${remaining.toFixed(2)}.`);
      }

      const info = db
        .prepare(
          `INSERT INTO wifi_payments
           (client_tx_id, charge_id, subscriber_id, amount, payment_date, payment_method, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          clientTxId,
          chargeId,
          charge.subscriber_id,
          amount,
          paymentDate,
          paymentMethod,
          remarks
        );
      return {
        payment: db.prepare('SELECT * FROM wifi_payments WHERE id = ?').get(info.lastInsertRowid),
        deduplicated: false,
      };
    });
  }

  router.post('/wifi/payments', (req: Request, res: Response) => {
    try {
      const result = recordWifiPaymentTx(req.body ?? {});
      res.status(result.deduplicated ? 200 : 201).json(result.payment);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- PISO NET: BRANCHES ----------------
  router.get('/pisonet/branches', (req: Request, res: Response) => {
    try {
      const includeArchived = req.query.includeArchived === '1';
      const db = getDb();
      const sql = includeArchived
        ? 'SELECT * FROM pisonet_branches ORDER BY is_archived ASC, name ASC'
        : 'SELECT * FROM pisonet_branches WHERE is_archived = 0 ORDER BY name ASC';
      res.json(db.prepare(sql).all());
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  router.post('/pisonet/branches', (req: Request, res: Response) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const address = String(req.body?.address ?? '').trim();
      const operatingUnits = parseNonNegativeNumber(req.body?.operating_units ?? 0, 'Operating units');
      const notes = String(req.body?.notes ?? '').trim();
      if (!name) throw new Error('Branch name is required.');
      const db = getDb();
      const info = db
        .prepare(
          'INSERT INTO pisonet_branches (name, address, operating_units, notes) VALUES (?, ?, ?, ?)'
        )
        .run(name, address, Math.round(operatingUnits), notes);
      res
        .status(201)
        .json(db.prepare('SELECT * FROM pisonet_branches WHERE id = ?').get(info.lastInsertRowid));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.put('/pisonet/branches/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const existing = db.prepare('SELECT * FROM pisonet_branches WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({error: 'Branch not found.'});

      const name =
        req.body?.name !== undefined ? String(req.body.name).trim() : String(existing.name);
      if (!name) throw new Error('Branch name is required.');
      const address =
        req.body?.address !== undefined ? String(req.body.address).trim() : String(existing.address);
      const operatingUnits =
        req.body?.operating_units !== undefined
          ? Math.round(parseNonNegativeNumber(req.body.operating_units, 'Operating units'))
          : Number(existing.operating_units);
      const notes =
        req.body?.notes !== undefined ? String(req.body.notes).trim() : String(existing.notes);
      const isArchived =
        req.body?.is_archived !== undefined
          ? req.body.is_archived
            ? 1
            : 0
          : Number(existing.is_archived);
      db.prepare(
        'UPDATE pisonet_branches SET name = ?, address = ?, operating_units = ?, notes = ?, is_archived = ? WHERE id = ?'
      ).run(name, address, operatingUnits, notes, isArchived, id);
      res.json(db.prepare('SELECT * FROM pisonet_branches WHERE id = ?').get(id));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/pisonet/branches/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const colCount = (
        db.prepare('SELECT COUNT(*) as c FROM pisonet_collections WHERE branch_id = ?').get(id) as {
          c: number;
        }
      ).c;
      const expCount = (
        db.prepare('SELECT COUNT(*) as c FROM pisonet_expenses WHERE branch_id = ?').get(id) as {
          c: number;
        }
      ).c;
      if (colCount > 0 || expCount > 0) {
        return res.status(409).json({
          error: 'This branch has collections or expenses. Archive it instead to keep historical records.',
        });
      }
      db.prepare('DELETE FROM pisonet_branches WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- PISO NET: MONTHLY COLLECTIONS ----------------
  router.get('/pisonet/collections', (req: Request, res: Response) => {
    try {
      const branchId = req.query.branchId ? Number(req.query.branchId) : null;
      const db = getDb();
      const sql = branchId
        ? `SELECT c.*, b.name as branch_name FROM pisonet_collections c
           JOIN pisonet_branches b ON b.id = c.branch_id
           WHERE c.branch_id = ?
           ORDER BY c.billing_month DESC, b.name ASC`
        : `SELECT c.*, b.name as branch_name FROM pisonet_collections c
           JOIN pisonet_branches b ON b.id = c.branch_id
           ORDER BY c.billing_month DESC, b.name ASC`;
      res.json(branchId ? db.prepare(sql).all(branchId) : db.prepare(sql).all());
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  function recordPisonetCollectionTx(body: Record<string, unknown>) {
    const clientTxId = body.client_tx_id ? String(body.client_tx_id).trim() : null;
    const branchId = Number(body.branch_id);
    const billingMonth = body.billing_month;
    const operatingUnits = Math.round(
      parseNonNegativeNumber(body.operating_units ?? 0, 'Operating units')
    );
    const amountCollected = parseNonNegativeNumber(body.amount_collected, 'Total amount collected');
    const collectionDate = body.collection_date;
    const remarks = String(body.remarks ?? '').trim();

    if (!branchId) throw new Error('Branch is required.');
    if (!isValidMonthStr(billingMonth)) throw new Error('Valid month/year (YYYY-MM) is required.');
    if (!isValidDateStr(collectionDate)) throw new Error('Valid collection date is required.');

    return withTransaction((db) => {
      if (clientTxId) {
        const dupTx = db
          .prepare('SELECT * FROM pisonet_collections WHERE client_tx_id = ?')
          .get(clientTxId);
        if (dupTx) return {collection: dupTx, deduplicated: true};
      }
      const dupMonth = db
        .prepare('SELECT id FROM pisonet_collections WHERE branch_id = ? AND billing_month = ?')
        .get(branchId, billingMonth);
      if (dupMonth) {
        throw new Error(
          'A monthly collection record already exists for this branch and month. Please edit the existing record instead.'
        );
      }

      const info = db
        .prepare(
          `INSERT INTO pisonet_collections
           (client_tx_id, branch_id, billing_month, operating_units, amount_collected, collection_date, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          clientTxId,
          branchId,
          billingMonth,
          operatingUnits,
          amountCollected,
          collectionDate,
          remarks
        );
      return {
        collection: db
          .prepare(
            `SELECT c.*, b.name as branch_name FROM pisonet_collections c
             JOIN pisonet_branches b ON b.id = c.branch_id WHERE c.id = ?`
          )
          .get(info.lastInsertRowid),
        deduplicated: false,
      };
    });
  }

  router.post('/pisonet/collections', (req: Request, res: Response) => {
    try {
      const result = recordPisonetCollectionTx(req.body ?? {});
      res.status(result.deduplicated ? 200 : 201).json(result.collection);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      sendError(res, err, msg.includes('already exists') ? 409 : 400);
    }
  });

  router.put('/pisonet/collections/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const existing = db.prepare('SELECT * FROM pisonet_collections WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({error: 'Collection record not found.'});

      const operatingUnits =
        req.body?.operating_units !== undefined
          ? Math.round(parseNonNegativeNumber(req.body.operating_units, 'Operating units'))
          : Number(existing.operating_units);
      const amountCollected =
        req.body?.amount_collected !== undefined
          ? parseNonNegativeNumber(req.body.amount_collected, 'Total amount collected')
          : Number(existing.amount_collected);
      const collectionDate =
        req.body?.collection_date !== undefined
          ? String(req.body.collection_date).trim()
          : String(existing.collection_date);
      if (!isValidDateStr(collectionDate)) throw new Error('Valid collection date is required.');
      const remarks =
        req.body?.remarks !== undefined ? String(req.body.remarks).trim() : String(existing.remarks);

      db.prepare(
        `UPDATE pisonet_collections
         SET operating_units = ?, amount_collected = ?, collection_date = ?, remarks = ?
         WHERE id = ?`
      ).run(operatingUnits, amountCollected, collectionDate, remarks, id);
      res.json(
        db
          .prepare(
            `SELECT c.*, b.name as branch_name FROM pisonet_collections c
             JOIN pisonet_branches b ON b.id = c.branch_id WHERE c.id = ?`
          )
          .get(id)
      );
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/pisonet/collections/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      getDb().prepare('DELETE FROM pisonet_collections WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- PISO NET: EXPENSES (COMPLETELY SEPARATE FROM BOARDING HOUSE) ----------------
  router.get('/pisonet/expenses', (req: Request, res: Response) => {
    try {
      const branchId = req.query.branchId ? Number(req.query.branchId) : null;
      const db = getDb();
      const sql = branchId
        ? `SELECT e.*, b.name as branch_name FROM pisonet_expenses e
           LEFT JOIN pisonet_branches b ON b.id = e.branch_id
           WHERE (e.branch_id = ? OR e.branch_id IS NULL)
           ORDER BY e.expense_date DESC, e.id DESC`
        : `SELECT e.*, b.name as branch_name FROM pisonet_expenses e
           LEFT JOIN pisonet_branches b ON b.id = e.branch_id
           ORDER BY e.expense_date DESC, e.id DESC`;
      res.json(branchId ? db.prepare(sql).all(branchId) : db.prepare(sql).all());
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  function recordPisonetExpenseTx(body: Record<string, unknown>) {
    const clientTxId = body.client_tx_id ? String(body.client_tx_id).trim() : null;
    const branchId = body.branch_id ? Number(body.branch_id) : null;
    const category = String(body.category ?? '').trim();
    const description = String(body.description ?? '').trim();
    const amount = parsePositiveNumber(body.amount, 'Expense amount');
    const expenseDate = body.expense_date;
    const paymentMethod = String(body.payment_method ?? 'Cash').trim() || 'Cash';
    const remarks = String(body.remarks ?? '').trim();

    if (!category) throw new Error('Category is required.');
    if (!description) throw new Error('Description is required.');
    if (!isValidDateStr(expenseDate)) throw new Error('Valid expense date is required.');

    return withTransaction((db) => {
      if (clientTxId) {
        const dup = db
          .prepare('SELECT * FROM pisonet_expenses WHERE client_tx_id = ?')
          .get(clientTxId);
        if (dup) return {expense: dup, deduplicated: true};
      }
      const info = db
        .prepare(
          `INSERT INTO pisonet_expenses (client_tx_id, branch_id, category, description, amount, expense_date, payment_method, remarks)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          clientTxId,
          branchId,
          category,
          description,
          amount,
          expenseDate,
          paymentMethod,
          remarks
        );
      return {
        expense: db
          .prepare('SELECT * FROM pisonet_expenses WHERE id = ?')
          .get(info.lastInsertRowid),
        deduplicated: false,
      };
    });
  }

  router.post('/pisonet/expenses', (req: Request, res: Response) => {
    try {
      const result = recordPisonetExpenseTx(req.body ?? {});
      res.status(result.deduplicated ? 200 : 201).json(result.expense);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.put('/pisonet/expenses/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      const db = getDb();
      const existing = db.prepare('SELECT * FROM pisonet_expenses WHERE id = ?').get(id) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({error: 'Expense not found.'});

      const branchId =
        req.body?.branch_id !== undefined
          ? req.body.branch_id
            ? Number(req.body.branch_id)
            : null
          : (existing.branch_id as number | null);
      const category =
        req.body?.category !== undefined
          ? String(req.body.category).trim()
          : String(existing.category);
      const description =
        req.body?.description !== undefined
          ? String(req.body.description).trim()
          : String(existing.description);
      const amount =
        req.body?.amount !== undefined
          ? parsePositiveNumber(req.body.amount, 'Amount')
          : Number(existing.amount);
      const expenseDate =
        req.body?.expense_date !== undefined
          ? String(req.body.expense_date).trim()
          : String(existing.expense_date);
      if (!isValidDateStr(expenseDate)) throw new Error('Valid expense date is required.');
      const paymentMethod =
        req.body?.payment_method !== undefined
          ? String(req.body.payment_method).trim()
          : String(existing.payment_method);
      const remarks =
        req.body?.remarks !== undefined
          ? String(req.body.remarks).trim()
          : String(existing.remarks);

      db.prepare(
        `UPDATE pisonet_expenses
         SET branch_id = ?, category = ?, description = ?, amount = ?, expense_date = ?, payment_method = ?, remarks = ?
         WHERE id = ?`
      ).run(branchId, category, description, amount, expenseDate, paymentMethod, remarks, id);
      res.json(db.prepare('SELECT * FROM pisonet_expenses WHERE id = ?').get(id));
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  router.delete('/pisonet/expenses/:id', (req: Request, res: Response) => {
    try {
      const id = Number(req.params.id);
      getDb().prepare('DELETE FROM pisonet_expenses WHERE id = ?').run(id);
      res.json({deleted: true});
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // ---------------- OFFLINE QUEUE BATCH SYNC ----------------
  router.post('/sync/batch', (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const results: Array<{client_tx_id: string; status: 'synced' | 'failed'; error?: string}> = [];

    for (const item of items) {
      const clientTxId = String(item?.client_tx_id ?? '');
      const type = String(item?.type ?? '');
      const payload = {...(item?.payload ?? {}), client_tx_id: clientTxId};
      try {
        if (type === 'bh_rent_payment') {
          recordBhRentPaymentTx(payload);
        } else if (type === 'wifi_payment') {
          recordWifiPaymentTx(payload);
        } else if (type === 'pisonet_collection') {
          recordPisonetCollectionTx(payload);
        } else if (type === 'bh_expense') {
          recordBhExpenseTx(payload);
        } else if (type === 'pisonet_expense') {
          recordPisonetExpenseTx(payload);
        } else {
          throw new Error(`Unsupported offline transaction type: ${type}`);
        }
        results.push({client_tx_id: clientTxId, status: 'synced'});
      } catch (err) {
        results.push({
          client_tx_id: clientTxId,
          status: 'failed',
          error: err instanceof Error ? err.message : 'Sync failed',
        });
      }
    }
    res.json({results});
  });

  return router;
}
