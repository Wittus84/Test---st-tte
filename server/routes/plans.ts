import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { requireLeader } from '../auth.ts';
import { HttpError, audit, date, id, one, param, parse, required, residentExists, text } from '../http.ts';
import { localDate } from '../time.ts';

const GOAL_COLS = `g.id, g.resident_id as "residentId", r.name as "residentName", g.parent_id as "parentId", g.kind,
  g.title, g.description, g.responsible_id as "responsibleId", u.name as "responsibleName",
  g.start_date as "startDate", g.follow_up_date as "followUpDate", g.status,
  (g.follow_up_date < $1::date and g.status in ('not_started','in_progress')) as overdue,
  coalesce(gn.n, 0) as "noteCount",
  g.updated_at as "updatedAt"`;

const APPT_COLS = `a.id, a.resident_id as "residentId", r.name as "residentName", r.address as "residentAddress",
  a.staff_id as "staffId", u.name as "staffName", a.starts_at as "startsAt", a.ends_at as "endsAt", a.type, a.note`;

const goalStatus = z.enum(['not_started', 'in_progress', 'achieved', 'not_achieved']);

export function planRoutes(db: Db) {
  const r = Router();

  // ---- Goals and action plans ----

  r.get('/goals', async (req, res) => {
    const q = parse(z.object({
      residentId: id.optional(),
      status: z.union([goalStatus, z.literal('overdue')]).optional(),
    }), req.query);
    const rows = await db.query(
      `select ${GOAL_COLS} from goals g join residents r on r.id = g.resident_id left join users u on u.id = g.responsible_id
          left join (select goal_id, count(*)::int as n from goal_notes group by goal_id) gn on gn.goal_id = g.id
        where ($2::uuid is null or g.resident_id = $2)
          and ($3::text is null
               or ($3 = 'overdue' and g.follow_up_date < $1::date and g.status in ('not_started','in_progress'))
               or g.status = $3)
          and r.active
        order by r.name, g.follow_up_date`,
      [localDate(), q.residentId ?? null, q.status ?? null],
    );
    res.json(rows);
  });

  const goalInput = z.object({
    residentId: id,
    parentId: id.nullable().default(null),
    kind: z.enum(['goal', 'subgoal', 'intervention']).default('goal'),
    title: required(200),
    description: text(4000).default(''),
    responsibleId: id.nullable().default(null),
    startDate: date,
    followUpDate: date,
    status: goalStatus.default('not_started'),
  });

  async function checkHierarchy(residentId: string, kind: string, parentId: string | null, selfId?: string) {
    if (kind === 'goal') {
      if (parentId) throw new HttpError(400, 'goal_cannot_have_parent');
      return;
    }
    if (!parentId) throw new HttpError(400, 'parent_required');
    if (parentId === selfId) throw new HttpError(400, 'invalid_parent');
    const allowed = kind === 'subgoal' ? ['goal'] : ['goal', 'subgoal'];
    const parent = (await db.query<{ kind: string }>(
      'select kind from goals where id = $1 and resident_id = $2', [parentId, residentId]))[0];
    if (!parent || !allowed.includes(parent.kind)) throw new HttpError(400, 'invalid_parent');
  }

  r.post('/goals', async (req, res) => {
    const b = parse(goalInput, req.body);
    if (b.followUpDate < b.startDate) throw new HttpError(400, 'follow_up_before_start');
    await residentExists(db, b.residentId);
    await checkHierarchy(b.residentId, b.kind, b.parentId);
    const [row] = await db.query<{ id: string }>(
      `insert into goals(resident_id, parent_id, kind, title, description, responsible_id, start_date, follow_up_date, status, created_by, updated_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) returning id`,
      [b.residentId, b.parentId, b.kind, b.title, b.description, b.responsibleId, b.startDate, b.followUpDate, b.status, req.user!.id],
    );
    await audit(db, req, 'create', 'goal', row.id, b.residentId, { kind: b.kind });
    res.status(201).json(row);
  });

  r.patch('/goals/:id', async (req, res) => {
    const goalId = param(req, 'id');
    const b = parse(z.object({
      title: required(200), description: text(4000), responsibleId: id.nullable(),
      startDate: date, followUpDate: date, status: goalStatus,
    }).partial(), req.body);
    const g = await one<{ resident_id: string; start_date: string; follow_up_date: string; status: string }>(db,
      'select resident_id, start_date, follow_up_date, status from goals where id = $1', [goalId]);
    const start = b.startDate ?? g.start_date;
    const follow = b.followUpDate ?? g.follow_up_date;
    if (follow < start) throw new HttpError(400, 'follow_up_before_start');
    const setResponsible = 'responsibleId' in (req.body ?? {});
    await db.query(
      `update goals set title = coalesce($2, title), description = coalesce($3, description),
         responsible_id = case when $4 then $5::uuid else responsible_id end,
         start_date = $6, follow_up_date = $7, status = coalesce($8, status),
         updated_by = $9, updated_at = now() where id = $1`,
      [goalId, b.title ?? null, b.description ?? null, setResponsible, b.responsibleId ?? null, start, follow, b.status ?? null, req.user!.id],
    );
    await audit(db, req, 'update', 'goal', goalId, g.resident_id, {
      fields: Object.keys(b), ...(b.status && b.status !== g.status ? { status: { from: g.status, to: b.status } } : {}),
    });
    res.json({ ok: true });
  });

  r.get('/goals/:id/notes', async (req, res) => {
    const goalId = param(req, 'id');
    res.json(await db.query(
      `select gn.id, gn.body, gn.created_at as "createdAt", u.name as "authorName"
         from goal_notes gn join users u on u.id = gn.author_id where gn.goal_id = $1 order by gn.created_at desc`,
      [goalId],
    ));
  });

  r.post('/goals/:id/notes', async (req, res) => {
    const goalId = param(req, 'id');
    const b = parse(z.object({ body: required(4000) }), req.body);
    const g = await one<{ resident_id: string }>(db, 'select resident_id from goals where id = $1', [goalId]);
    const [row] = await db.query<{ id: string }>(
      'insert into goal_notes(goal_id, author_id, body) values ($1,$2,$3) returning id', [goalId, req.user!.id, b.body]);
    await audit(db, req, 'create', 'goal_note', row.id, g.resident_id);
    res.status(201).json(row);
  });

  // ---- Appointments (planning) ----

  r.get('/appointments', async (req, res) => {
    const q = parse(z.object({
      from: z.iso.datetime({ offset: true }),
      to: z.iso.datetime({ offset: true }),
      staffId: id.optional(),
      residentId: id.optional(),
    }), req.query);
    if (new Date(q.to).getTime() - new Date(q.from).getTime() > 62 * 86400_000) throw new HttpError(400, 'range_too_long');
    res.json(await db.query(
      `select ${APPT_COLS} from appointments a join residents r on r.id = a.resident_id join users u on u.id = a.staff_id
        where a.starts_at < $2 and a.ends_at > $1
          and ($3::uuid is null or a.staff_id = $3) and ($4::uuid is null or a.resident_id = $4)
        order by a.starts_at`,
      [q.from, q.to, q.staffId ?? null, q.residentId ?? null],
    ));
  });

  const apptInput = z.object({
    residentId: id,
    staffId: id,
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    type: z.enum(['visit', 'meeting', 'phone', 'other']).default('visit'),
    note: text(1000).default(''),
  });

  r.post('/appointments', async (req, res) => {
    const b = parse(apptInput, req.body);
    if (new Date(b.endsAt) <= new Date(b.startsAt)) throw new HttpError(400, 'ends_before_start');
    await residentExists(db, b.residentId);
    await one(db, 'select id from users where id = $1 and active', [b.staffId], 'staff_not_found');
    const [row] = await db.query<{ id: string }>(
      `insert into appointments(resident_id, staff_id, starts_at, ends_at, type, note, created_by, updated_by)
       values ($1,$2,$3,$4,$5,$6,$7,$7) returning id`,
      [b.residentId, b.staffId, b.startsAt, b.endsAt, b.type, b.note, req.user!.id],
    );
    await audit(db, req, 'create', 'appointment', row.id, b.residentId);
    res.status(201).json(row);
  });

  r.patch('/appointments/:id', async (req, res) => {
    const apptId = param(req, 'id');
    const b = parse(apptInput.partial(), req.body);
    const a = await one<{ resident_id: string; starts_at: Date; ends_at: Date }>(db,
      'select resident_id, starts_at, ends_at from appointments where id = $1', [apptId]);
    const start = new Date(b.startsAt ?? a.starts_at);
    const end = new Date(b.endsAt ?? a.ends_at);
    if (end <= start) throw new HttpError(400, 'ends_before_start');
    const sent = new Set(Object.keys(req.body ?? {}));
    if (sent.has('residentId')) await residentExists(db, b.residentId!);
    if (sent.has('staffId')) await one(db, 'select id from users where id = $1 and active', [b.staffId], 'staff_not_found');
    await db.query(
      `update appointments set resident_id = coalesce($2, resident_id), staff_id = coalesce($3, staff_id),
         starts_at = $4, ends_at = $5, type = coalesce($6, type), note = coalesce($7, note),
         updated_by = $8, updated_at = now() where id = $1`,
      [apptId, sent.has('residentId') ? b.residentId : null, sent.has('staffId') ? b.staffId : null,
        start.toISOString(), end.toISOString(), sent.has('type') ? b.type : null, sent.has('note') ? b.note : null, req.user!.id],
    );
    await audit(db, req, 'update', 'appointment', apptId, b.residentId ?? a.resident_id, { fields: [...sent] });
    res.json({ ok: true });
  });

  r.delete('/appointments/:id', requireLeader, async (req, res) => {
    const apptId = param(req, 'id');
    const a = await one<{ resident_id: string; starts_at: Date; note: string }>(db,
      'select resident_id, starts_at, note from appointments where id = $1', [apptId]);
    await db.query('delete from appointments where id = $1', [apptId]);
    await audit(db, req, 'delete', 'appointment', apptId, a.resident_id, { startsAt: a.starts_at, note: a.note });
    res.json({ ok: true });
  });

  return r;
}
