/**
 * Fictional test data. Every person, address and doctor here is made up.
 * Dates are relative to today, so the demo always has appointments "this week".
 */
import { pathToFileURL } from 'node:url';
import type { Db } from './db.ts';
import { hashPassword } from './auth.ts';
import { addDays, localDate, zonedInstant } from './time.ts';

export const DEMO_DEFAULT_PASSWORD = 'StotteSpor2026';

const STAFF = [
  { email: 'leder@eksempel.dk', name: 'Julie Andersen', title: 'Teamleder', role: 'leader' },
  { email: 'mikkel@eksempel.dk', name: 'Mikkel Holm', title: 'Socialpædagog', role: 'staff' },
  { email: 'sara@eksempel.dk', name: 'Sara Lind', title: 'Socialpædagog', role: 'staff' },
  { email: 'jonas@eksempel.dk', name: 'Jonas Berg', title: 'Pædagogisk assistent', role: 'staff' },
] as const;

const RESIDENTS = [
  ['Anna Madsen', '1975-01-12', 'Bakkevej 12, 8000 Aarhus C', '§107 · Midlertidigt botilbud', 'residence'],
  ['Lars Nielsen', '1978-02-20', 'Engtoften 13, 8210 Aarhus V', '§85 · Socialpædagogisk støtte', 'home'],
  ['Mette Sørensen', '1981-03-05', 'Skovvænget 14, 8240 Risskov', '§85 · Socialpædagogisk støtte', 'home'],
  ['Peter Jensen', '1984-04-18', 'Solbakken 15, 8000 Aarhus C', '§107 · Midlertidigt botilbud', 'residence'],
  ['Sofie Andersen', '1987-05-30', 'Kirkegade 16, 8260 Viby J', '§85 · Socialpædagogisk støtte', 'home'],
  ['Henrik Larsen', '1990-06-09', 'Havnegade 17, 8000 Aarhus C', '§85 · Socialpædagogisk støtte', 'home'],
  ['Maria Hansen', '1993-07-22', 'Parkvej 18, 8200 Aarhus N', '§108 · Længerevarende botilbud', 'residence'],
  ['Thomas Pedersen', '1996-08-14', 'Åboulevarden 19, 8000 Aarhus C', '§85 · Socialpædagogisk støtte', 'home'],
] as const;

const NOTE_TEXTS: [string, string][] = [
  ['daily', '{n} deltog i en rolig gåtur i nærområdet. Vi talte om dagens aktiviteter, og {n} gav udtryk for at være glad for en tydelig dagsplan.'],
  ['wellbeing', 'Vi fulgte op på den aftalte struktur i hverdagen. {n} klarede morgenrutinen med verbal støtte og ønsker at arbejde videre med mere selvstændighed.'],
  ['health', '{n} nævnte lidt hovedpine om formiddagen. Drak et glas vand og hvilede en halv time; havde det bedre ved frokost.'],
  ['contact', 'Telefonsamtale med pårørende om planer for weekenden. Aftalt at {n} selv ringer søndag.'],
  ['daily', 'Vi lavede madplan for ugen sammen. {n} valgte selv to retter og skrev indkøbslisten.'],
];

const GOALS = [
  'Mere selvstændighed i hverdagen',
  'Deltage i sociale fællesskaber',
  'Skabe en stabil døgnrytme',
  'Tryghed ved indkøb',
];

const MEDS = [
  ['Vitamin D', '20 µg', '1 tablet', ['08:00'], 'regular'],
  ['Melatonin', '2 mg', '1 tablet', ['21:00'], 'regular'],
  ['Paracetamol', '500 mg', '1–2 tabletter, højst 4 gange i døgnet', [], 'prn'],
  ['Vitamin B12', '1 mg', '1 tablet', ['08:00'], 'regular'],
  ['Cetirizin', '10 mg', '1 tablet', ['08:00', '20:00'], 'regular'],
] as const;

export async function seedDemo(db: Db, opts: { onlyIfEmpty?: boolean; password?: string; log?: boolean } = {}) {
  const [{ count }] = await db.query<{ count: number }>('select count(*)::int as count from users');
  if (opts.onlyIfEmpty && count > 0) return;
  const password = opts.password ?? DEMO_DEFAULT_PASSWORD;
  const hash = await hashPassword(password);
  const today = localDate();
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));

  await db.tx(async (t) => {
    const staffIds: string[] = [];
    for (const s of STAFF) {
      const [row] = await t.query<{ id: string }>(
        `insert into users(email, name, title, role, password_hash) values ($1,$2,$3,$4,$5) returning id`,
        [s.email, s.name, s.title, s.role, hash],
      );
      staffIds.push(row.id);
    }
    const leader = staffIds[0];

    const residentIds: string[] = [];
    for (const [i, [name, birth, address, provision, type]] of RESIDENTS.entries()) {
      const relative = `Pårørende: ${['Lene', 'Jens', 'Hanne', 'Ole'][i % 4]} ${name.split(' ')[1]} (fiktiv) · tlf. ikke angivet`;
      const [row] = await t.query<{ id: string }>(
        `insert into residents(name, birth_date, address, contacts, primary_staff_id, provision, support_type, created_by, updated_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$8) returning id`,
        [name, birth, address, relative, staffIds[i % 4], provision, type, leader],
      );
      residentIds.push(row.id);
    }

    for (const [i, rid] of residentIds.entries()) {
      const first = RESIDENTS[i][0].split(' ')[0];
      const author = staffIds[i % 4];
      // Notes over the last four days.
      for (let k = 0; k < 4; k++) {
        const [cat, body] = NOTE_TEXTS[(i + k) % NOTE_TEXTS.length];
        const at = zonedInstant(addDays(today, -k), `${String(9 + ((i + k) % 8)).padStart(2, '0')}:15`);
        await t.query(
          'insert into notes(resident_id, author_id, category, body, occurred_at) values ($1,$2,$3,$4,$5)',
          [rid, staffIds[(i + k) % 4], cat, body.replaceAll('{n}', first), at.toISOString()],
        );
      }
      await t.query(
        'insert into observations(resident_id, author_id, kind, body, occurred_at) values ($1,$2,$3,$4,$5)',
        [rid, author, ['sleep', 'mood', 'food'][i % 3], ['Sov godt hele natten.', 'Rolig og i godt humør.', 'Spiste hele morgenmaden.'][i % 3],
          zonedInstant(today, '08:30').toISOString()],
      );

      // One main goal per resident; some are overdue for follow-up, one is achieved.
      const followUp = addDays(today, i < 3 ? -(i + 2) : 7 + i);
      const [goal] = await t.query<{ id: string }>(
        `insert into goals(resident_id, kind, title, description, responsible_id, start_date, follow_up_date, status, created_by, updated_by)
         values ($1,'goal',$2,$3,$4,$5,$6,$7,$8,$8) returning id`,
        [rid, GOALS[i % GOALS.length], 'Vi arbejder med små, overskuelige skridt og følger løbende op sammen med borgeren.',
          author, addDays(today, -40), followUp, i === 7 ? 'achieved' : 'in_progress', leader],
      );
      const [sub] = await t.query<{ id: string }>(
        `insert into goals(resident_id, parent_id, kind, title, responsible_id, start_date, follow_up_date, status, created_by, updated_by)
         values ($1,$2,'subgoal',$3,$4,$5,$6,'in_progress',$7,$7) returning id`,
        [rid, goal.id, ['Planlægge ugens indkøb', 'Gå til fællesspisning én gang om ugen', 'Stå op senest kl. 8 på hverdage', 'Handle alene i den lokale butik'][i % 4],
          author, addDays(today, -30), addDays(today, 14), leader],
      );
      await t.query(
        `insert into goals(resident_id, parent_id, kind, title, responsible_id, start_date, follow_up_date, status, created_by, updated_by)
         values ($1,$2,'intervention',$3,$4,$5,$6,'in_progress',$7,$7)`,
        [rid, sub.id, 'Ugentlig samtale med kontaktperson og visuel ugeplan', author, addDays(today, -30), addDays(today, 21), leader],
      );
      await t.query('insert into goal_notes(goal_id, author_id, body, created_at) values ($1,$2,$3,$4)',
        [goal.id, author, `${first} har taget godt imod de første skridt. Vi fortsætter planen uændret.`, zonedInstant(addDays(today, -10), '14:00').toISOString()]);

      if (i < MEDS.length) {
        const [name, strength, dose, times, kind] = MEDS[i];
        await t.query(
          `insert into medications(resident_id, name, strength, dose, times, kind, start_date, prescribed_by, created_by, updated_by)
           values ($1,$2,$3,$4,$5,$6,$7,'Dr. Emil Lund (fiktiv)',$8,$8)`,
          [rid, name, strength, dose, times, kind, addDays(today, -60), leader],
        );
      }
    }

    // Appointments every day this week (support also happens at weekends), four a day, spread over the staff.
    const slots = [['09:00', '10:00', 'visit', 'Støtte til morgenrutine'], ['10:30', '11:30', 'visit', 'Gåtur og samtale'],
      ['13:00', '14:00', 'meeting', 'Indkøb og ugeplan'], ['15:00', '15:30', 'phone', 'Opfølgning på handleplan']] as const;
    for (let d = 0; d < 7; d++) {
      const day = addDays(monday, d);
      for (const [s, [start, end, type, note]] of slots.entries()) {
        const resident = residentIds[(d * 4 + s) % residentIds.length];
        await t.query(
          `insert into appointments(resident_id, staff_id, starts_at, ends_at, type, note, created_by, updated_by)
           values ($1,$2,$3,$4,$5,$6,$7,$7)`,
          [resident, staffIds[(d + s) % 4], zonedInstant(day, start).toISOString(), zonedInstant(day, end).toISOString(), type, note, leader],
        );
      }
    }
  });

  if (opts.log) {
    console.log(`Testdata oprettet. Log ind som ${STAFF[0].email} (leder) eller ${STAFF[1].email} (medarbejder).`);
  }
}

// `npm run seed` — fills an empty database with fictional data.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { openDb } = await import('./db.ts');
  const production = process.env.NODE_ENV === 'production';
  const password = process.env.DEMO_PASSWORD;
  if (production && !password) {
    console.error('Sæt DEMO_PASSWORD for at oprette testbrugere i produktion.');
    process.exit(1);
  }
  const db = await openDb({ url: process.env.DATABASE_URL, dataDir: process.env.PGLITE_DIR ?? '.data/pglite' });
  await seedDemo(db, { onlyIfEmpty: true, password, log: true });
  await db.close();
}
