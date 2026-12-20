import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { requireLeader } from '../auth.ts';
import { HttpError, audit, date, id, one, param, parse, required, residentExists, text } from '../http.ts';

const residentInput = z.object({
  name: required(120),
  birthDate: date,
  address: text(300).default(''),
  contacts: text(1000).default(''),
  primaryStaffId: id.nullable().default(null),
  provision: text(300).default(''),
  supportType: z.enum(['home', 'residence']).default('home'),
  active: z.boolean().default(true),
});

const RESIDENT_COLS = `r.id, r.name, r.birth_date as "birthDate", r.address, r.contacts,
  r.primary_staff_id as "primaryStaffId", u.name as "primaryStaffName", r.provision,
  r.support_type as "supportType", r.active, r.updated_at as "updatedAt"`;

const NOTE_COLS = `n.id, n.resident_id as "residentId", n.author_id as "authorId", u.name as "authorName",
  n.category, n.body, n.occurred_at as "occurredAt", n.created_at as "createdAt", n.updated_at as "updatedAt"`;

export function residentRoutes(db: Db) {
  const r = Router();

  r.get('/residents', async (req, res) => {
    const q = parse(z.object({ q: text(100).optional(), all: z.enum(['1']).optional() }), req.query);
    const rows = await db.query(
      `select ${RESIDENT_COLS} from residents r left join users u on u.id = r.primary_staff_id
        where ($1::text is null or r.name ilike '%' || $1 || '%' or r.address ilike '%' || $1 || '%')
          and ($2::boolean or r.active)
        order by r.name`,
      [q.q || null, q.all === '1'],
    );
    res.json(rows);
  });

  r.post('/residents', requireLeader, async (req, res) => {
    const b = parse(residentInput, req.body);
    const [row] = await db.query<{ id: string }>(
      `insert into residents(name, birth_date, address, contacts, primary_staff_id, provision, support_type, active, created_by, updated_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) returning id`,
      [b.name, b.birthDate, b.address, b.contacts, b.primaryStaffId, b.provision, b.supportType, b.active, req.user!.id],
    );
    await audit(db, req, 'create', 'resident', row.id, row.id);
    res.status(201).json(row);
  });

  // Opening a resident's record is logged: health and social data need an access trail.
  r.get('/residents/:id', async (req, res) => {
    const residentId = param(req, 'id');
    const row = await one(db,
      `select ${RESIDENT_COLS} from residents r left join users u on u.id = r.primary_staff_id where r.id = $1`,
      [residentId], 'resident_not_found');
    await audit(db, req, 'view', 'resident', residentId, residentId);
    res.json(row);
  });

  r.patch('/residents/:id', requireLeader, async (req, res) => {
    const residentId = param(req, 'id');
    const b = parse(residentInput.partial(), req.body);
    await residentExists(db, residentId);
    // Only fields present in the request change; primaryStaffId may be set to null on purpose.
    const sets: string[] = [];
    const vals: unknown[] = [residentId, req.user!.id];
    const map: Record<string, string> = {
      name: 'name', birthDate: 'birth_date', address: 'address', contacts: 'contacts', primaryStaffId: 'primary_staff_id',
      provision: 'provision', supportType: 'support_type', active: 'active',
    };
    const sent = Object.keys(req.body ?? {}).filter((k) => Object.hasOwn(map, k));
    for (const k of sent) {
      vals.push((b as Record<string, unknown>)[k]);
      sets.push(`${map[k]} = $${vals.length}`);
    }
    if (sets.length) {
      await db.query(`update residents set ${sets.join(', ')}, updated_by = $2, updated_at = now() where id = $1`, vals);
      await audit(db, req, 'update', 'resident', residentId, residentId, { fields: sent });
    }
    res.json({ ok: true });
  });

  // ---- Diary notes ----

  r.get('/residents/:id/notes', async (req, res) => {
    const residentId = param(req, 'id');
    const q = parse(z.object({ category: z.enum(['daily', 'wellbeing', 'health', 'contact', 'other']).optional() }), req.query);
    res.json(await db.query(
      `select ${NOTE_COLS} from notes n join users u on u.id = n.author_id
        where n.resident_id = $1 and ($2::text is null or n.category = $2)
        order by n.occurred_at desc limit 300`,
      [residentId, q.category ?? null],
    ));
  });

  const noteInput = z.object({
    category: z.enum(['daily', 'wellbeing', 'health', 'contact', 'other']),
    body: required(10000),
    occurredAt: z.iso.datetime({ offset: true }).optional(),
  });

  r.post('/residents/:id/notes', async (req, res) => {
    const residentId = param(req, 'id');
    const b = parse(noteInput, req.body);
    await residentExists(db, residentId);
    const [row] = await db.query<{ id: string }>(
      `insert into notes(resident_id, author_id, category, body, occurred_at) values ($1,$2,$3,$4,coalesce($5::timestamptz, now())) returning id`,
      [residentId, req.user!.id, b.category, b.body, b.occurredAt ?? null],
    );
    await audit(db, req, 'create', 'note', row.id, residentId, { category: b.category });
    res.status(201).json(row);
  });

  // A note can be corrected by its author; the earlier text is kept in the audit log.
  r.patch('/notes/:id', async (req, res) => {
    const noteId = param(req, 'id');
    const b = parse(noteInput.partial(), req.body);
    const note = await one<{ author_id: string; resident_id: string; body: string; category: string }>(db,
      'select author_id, resident_id, body, category from notes where id = $1', [noteId]);
    if (note.author_id !== req.user!.id) throw new HttpError(403, 'only_author_can_edit');
    await db.query(
      `update notes set category = coalesce($2, category), body = coalesce($3, body),
         occurred_at = coalesce($4::timestamptz, occurred_at), updated_at = now() where id = $1`,
      [noteId, b.category ?? null, b.body ?? null, b.occurredAt ?? null],
    );
    await audit(db, req, 'update', 'note', noteId, note.resident_id, { previous: { body: note.body, category: note.category } });
    res.json({ ok: true });
  });

  // ---- Observations ----

  r.get('/residents/:id/observations', async (req, res) => {
    const residentId = param(req, 'id');
    res.json(await db.query(
      `select o.id, o.kind, o.body, o.occurred_at as "occurredAt", u.name as "authorName"
         from observations o join users u on u.id = o.author_id
        where o.resident_id = $1 order by o.occurred_at desc limit 300`,
      [residentId],
    ));
  });

  r.post('/residents/:id/observations', async (req, res) => {
    const residentId = param(req, 'id');
    const b = parse(z.object({
      kind: z.enum(['general', 'sleep', 'food', 'mood', 'pain', 'other']),
      body: required(2000),
      occurredAt: z.iso.datetime({ offset: true }).optional(),
    }), req.body);
    await residentExists(db, residentId);
    const [row] = await db.query<{ id: string }>(
      `insert into observations(resident_id, author_id, kind, body, occurred_at) values ($1,$2,$3,$4,coalesce($5::timestamptz, now())) returning id`,
      [residentId, req.user!.id, b.kind, b.body, b.occurredAt ?? null],
    );
    await audit(db, req, 'create', 'observation', row.id, residentId, { kind: b.kind });
    res.status(201).json(row);
  });

  // ---- Activity log for one resident. Staff see changes; leaders also see who opened the record. ----

  r.get('/residents/:id/activity', async (req, res) => {
    const residentId = param(req, 'id');
    const leader = req.user!.role === 'leader';
    res.json(await db.query(
      `select a.id, a.at, a.action, a.entity, u.name as "userName"
         from audit_log a left join users u on u.id = a.user_id
        where a.resident_id = $1 and ($2::boolean or a.action <> 'view')
        order by a.at desc limit 200`,
      [residentId, leader],
    ));
  });

  return r;
}
