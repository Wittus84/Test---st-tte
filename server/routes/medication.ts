import { Router } from 'express';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { requireLeader } from '../auth.ts';
import { HttpError, audit, date, id, one, param, parse, required, residentExists, text, time } from '../http.ts';
import { addDays, localDate, localTime } from '../time.ts';

const MED_COLS = `m.id, m.resident_id as "residentId", m.name, m.strength, m.dose, m.times, m.kind,
  m.start_date as "startDate", m.end_date as "endDate", m.prescribed_by as "prescribedBy", m.instructions,
  (m.start_date <= $2::date and (m.end_date is null or m.end_date >= $2::date)) as current`;

export interface ScheduleSlot {
  medicationId: string;
  residentId: string;
  residentName: string;
  name: string;
  strength: string;
  dose: string;
  kind: 'regular' | 'prn';
  instructions: string;
  time: string | null;
  due: boolean;
  administrations: { id: string; status: string; reason: string; givenAt: string; givenByName: string }[];
}

/**
 * Builds the medication schedule for one Danish calendar date: one slot per regular dose time,
 * and one slot per PRN (as-needed) medication listing every dose given that day.
 */
export async function medicationSchedule(db: Db, day: string, residentId?: string): Promise<ScheduleSlot[]> {
  const meds = await db.query<{
    id: string; residentId: string; residentName: string; name: string; strength: string; dose: string;
    times: string[]; kind: 'regular' | 'prn'; instructions: string;
  }>(
    `select m.id, m.resident_id as "residentId", r.name as "residentName", m.name, m.strength, m.dose, m.times, m.kind, m.instructions
       from medications m join residents r on r.id = m.resident_id
      where r.active and m.start_date <= $1::date and (m.end_date is null or m.end_date >= $1::date)
        and ($2::uuid is null or m.resident_id = $2)
      order by r.name, m.name`,
    [day, residentId ?? null],
  );
  const given = await db.query<{
    id: string; medicationId: string; time: string | null; status: string; reason: string; givenAt: string; givenByName: string;
  }>(
    `select a.id, a.medication_id as "medicationId", a.scheduled_time as time, a.status, a.reason,
            a.given_at as "givenAt", u.name as "givenByName"
       from administrations a join users u on u.id = a.given_by
      where a.scheduled_date = $1::date and ($2::uuid is null or a.resident_id = $2)
      order by a.given_at`,
    [day, residentId ?? null],
  );
  const today = localDate();
  const now = localTime();
  const slots: ScheduleSlot[] = [];
  for (const m of meds) {
    const base = {
      medicationId: m.id, residentId: m.residentId, residentName: m.residentName, name: m.name,
      strength: m.strength, dose: m.dose, kind: m.kind, instructions: m.instructions,
    };
    if (m.kind === 'prn') {
      slots.push({ ...base, time: null, due: false, administrations: given.filter((g) => g.medicationId === m.id) });
      continue;
    }
    for (const t of [...m.times].sort()) {
      const adm = given.filter((g) => g.medicationId === m.id && g.time === t);
      const due = adm.length === 0 && (day < today || (day === today && t <= now));
      slots.push({ ...base, time: t, due, administrations: adm });
    }
  }
  return slots.sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || a.residentName.localeCompare(b.residentName));
}

export function medicationRoutes(db: Db) {
  const r = Router();

  r.get('/residents/:id/medications', async (req, res) => {
    const residentId = param(req, 'id');
    res.json(await db.query(
      `select ${MED_COLS} from medications m where m.resident_id = $1 order by current desc, m.kind, m.name`,
      [residentId, localDate()],
    ));
  });

  const medInput = z.object({
    residentId: id,
    name: required(200),
    strength: text(100).default(''),
    dose: required(200),
    times: z.array(time).max(12).default([]),
    kind: z.enum(['regular', 'prn']),
    startDate: date,
    endDate: date.nullable().default(null),
    prescribedBy: text(200).default(''),
    instructions: text(1000).default(''),
  });

  function checkMed(b: { kind: string; times: string[]; startDate: string; endDate: string | null }) {
    if (b.kind === 'regular' && b.times.length === 0) throw new HttpError(400, 'times_required');
    if (b.endDate && b.endDate < b.startDate) throw new HttpError(400, 'end_before_start');
  }

  // Only leaders change a medication list; everyone documents doses.
  r.post('/medications', requireLeader, async (req, res) => {
    const b = parse(medInput, req.body);
    b.times = [...new Set(b.times)].sort();
    checkMed(b);
    await residentExists(db, b.residentId);
    const [row] = await db.query<{ id: string }>(
      `insert into medications(resident_id, name, strength, dose, times, kind, start_date, end_date, prescribed_by, instructions, created_by, updated_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) returning id`,
      [b.residentId, b.name, b.strength, b.dose, b.times, b.kind, b.startDate, b.endDate, b.prescribedBy, b.instructions, req.user!.id],
    );
    await audit(db, req, 'create', 'medication', row.id, b.residentId, { name: b.name });
    res.status(201).json(row);
  });

  r.patch('/medications/:id', requireLeader, async (req, res) => {
    const medId = param(req, 'id');
    const b = parse(medInput.omit({ residentId: true }).partial(), req.body);
    const cur = await one<{
      resident_id: string; name: string; strength: string; dose: string; times: string[]; kind: 'regular' | 'prn';
      start_date: string; end_date: string | null; prescribed_by: string; instructions: string;
    }>(db, 'select * from medications where id = $1', [medId]);
    const sent = new Set(Object.keys(req.body ?? {}));
    const pick = <K extends keyof typeof b>(k: K, fallback: unknown) => (sent.has(k as string) ? b[k] : fallback);
    const next = {
      name: pick('name', cur.name), strength: pick('strength', cur.strength), dose: pick('dose', cur.dose),
      times: [...new Set((pick('times', cur.times) as string[]))].sort(), kind: pick('kind', cur.kind) as string,
      startDate: pick('startDate', cur.start_date) as string, endDate: pick('endDate', cur.end_date) as string | null,
      prescribedBy: pick('prescribedBy', cur.prescribed_by), instructions: pick('instructions', cur.instructions),
    };
    checkMed(next);
    await db.query(
      `update medications set name=$2, strength=$3, dose=$4, times=$5, kind=$6, start_date=$7, end_date=$8,
         prescribed_by=$9, instructions=$10, updated_by=$11, updated_at=now() where id=$1`,
      [medId, next.name, next.strength, next.dose, next.times, next.kind, next.startDate, next.endDate, next.prescribedBy, next.instructions, req.user!.id],
    );
    await audit(db, req, 'update', 'medication', medId, cur.resident_id, {
      fields: [...sent],
      previous: { dose: cur.dose, times: cur.times, endDate: cur.end_date, kind: cur.kind },
    });
    res.json({ ok: true });
  });

  r.get('/medication-schedule', async (req, res) => {
    const q = parse(z.object({ date: date.optional(), residentId: id.optional() }), req.query);
    res.json(await medicationSchedule(db, q.date ?? localDate(), q.residentId));
  });

  r.post('/administrations', async (req, res) => {
    const b = parse(z.object({
      medicationId: id,
      date: date,
      time: time.nullable().default(null),
      status: z.enum(['given', 'not_given']),
      reason: text(500).default(''),
    }), req.body);
    if (b.status === 'not_given' && !b.reason) throw new HttpError(400, 'reason_required');
    const today = localDate();
    // Doses are documented for today, or yesterday when registering late at night.
    if (b.date > today || b.date < addDays(today, -1)) throw new HttpError(400, 'date_out_of_range');
    const med = await one<{ resident_id: string; kind: string; times: string[]; start_date: string; end_date: string | null }>(db,
      'select resident_id, kind, times, start_date, end_date from medications where id = $1', [b.medicationId]);
    if (b.date < med.start_date || (med.end_date && b.date > med.end_date)) throw new HttpError(400, 'medication_not_active');
    if (med.kind === 'regular' && (!b.time || !med.times.includes(b.time))) throw new HttpError(400, 'invalid_time');
    if (med.kind === 'prn' && b.time) throw new HttpError(400, 'prn_has_no_time');
    if (med.kind === 'prn' && b.status !== 'given') throw new HttpError(400, 'prn_only_given');
    try {
      const [row] = await db.query<{ id: string }>(
        `insert into administrations(medication_id, resident_id, scheduled_date, scheduled_time, status, reason, given_by)
         values ($1,$2,$3,$4,$5,$6,$7) returning id`,
        [b.medicationId, med.resident_id, b.date, b.time, b.status, b.reason, req.user!.id],
      );
      await audit(db, req, 'create', 'administration', row.id, med.resident_id, { status: b.status, date: b.date, time: b.time });
      res.status(201).json(row);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'already_registered');
      throw err;
    }
  });

  return r;
}
