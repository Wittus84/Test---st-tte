import { Router } from 'express';
import type { Db } from '../db.ts';
import { addDays, localDate, zonedInstant } from '../time.ts';
import { medicationSchedule } from './medication.ts';

export function dashboardRoutes(db: Db) {
  const r = Router();

  r.get('/dashboard', async (req, res) => {
    const today = localDate();
    const from = zonedInstant(today, '00:00').toISOString();
    const to = zonedInstant(addDays(today, 1), '00:00').toISOString();
    const [myAppointments, overdueGoals, recentNotes, residentCount, appointmentCount, schedule] = await Promise.all([
      db.query(
        `select a.id, a.resident_id as "residentId", r.name as "residentName", r.address as "residentAddress",
                a.starts_at as "startsAt", a.ends_at as "endsAt", a.type, a.note
           from appointments a join residents r on r.id = a.resident_id
          where a.staff_id = $1 and a.starts_at < $3 and a.ends_at > $2 order by a.starts_at`,
        [req.user!.id, from, to],
      ),
      db.query(
        `select g.id, g.resident_id as "residentId", r.name as "residentName", g.title, g.kind,
                g.follow_up_date as "followUpDate", u.name as "responsibleName"
           from goals g join residents r on r.id = g.resident_id left join users u on u.id = g.responsible_id
          where r.active and g.follow_up_date < $1::date and g.status in ('not_started','in_progress')
          order by g.follow_up_date limit 20`,
        [today],
      ),
      db.query(
        `select n.id, n.resident_id as "residentId", r.name as "residentName", n.category, n.body,
                n.occurred_at as "occurredAt", u.name as "authorName"
           from notes n join residents r on r.id = n.resident_id join users u on u.id = n.author_id
          order by n.occurred_at desc limit 6`,
      ),
      db.query<{ n: number }>('select count(*)::int as n from residents where active'),
      db.query<{ n: number }>('select count(*)::int as n from appointments where starts_at < $2 and ends_at > $1', [from, to]),
      medicationSchedule(db, today),
    ]);
    const missingMedication = schedule.filter((s) => s.due);
    res.json({
      today,
      counts: { residents: residentCount[0].n, appointmentsToday: appointmentCount[0].n, overdueGoals: overdueGoals.length, missingMedication: missingMedication.length },
      myAppointments,
      overdueGoals,
      missingMedication,
      recentNotes,
    });
  });

  return r;
}
