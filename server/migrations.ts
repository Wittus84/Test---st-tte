/**
 * Database migrations, applied in order and recorded in schema_migrations.
 * Never edit a migration that has been applied somewhere: add a new one.
 */
export const migrations: { id: string; sql: string }[] = [
  {
    id: '0001_initial',
    sql: `
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text not null,
  title text not null default '',
  role text not null check (role in ('leader','staff')),
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index users_email_idx on users (lower(email));

create table sessions (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user_idx on sessions (user_id);

create table residents (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  birth_date date not null,
  address text not null default '',
  contacts text not null default '',
  primary_staff_id uuid references users(id),
  provision text not null default '',
  support_type text not null default 'home' check (support_type in ('home','residence')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_by uuid references users(id)
);

create table notes (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references residents(id),
  author_id uuid not null references users(id),
  category text not null check (category in ('daily','wellbeing','health','contact','other')),
  body text not null check (length(trim(body)) > 0),
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notes_resident_idx on notes (resident_id, occurred_at desc);

create table observations (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references residents(id),
  author_id uuid not null references users(id),
  kind text not null check (kind in ('general','sleep','food','mood','pain','other')),
  body text not null check (length(trim(body)) > 0),
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index observations_resident_idx on observations (resident_id, occurred_at desc);

create table goals (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references residents(id),
  parent_id uuid references goals(id),
  kind text not null default 'goal' check (kind in ('goal','subgoal','intervention')),
  title text not null check (length(trim(title)) > 0),
  description text not null default '',
  responsible_id uuid references users(id),
  start_date date not null,
  follow_up_date date not null,
  status text not null default 'not_started'
    check (status in ('not_started','in_progress','achieved','not_achieved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_by uuid references users(id),
  check (follow_up_date >= start_date)
);
create index goals_resident_idx on goals (resident_id);
create index goals_follow_up_idx on goals (follow_up_date, status);

create table goal_notes (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references goals(id),
  author_id uuid not null references users(id),
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);
create index goal_notes_goal_idx on goal_notes (goal_id, created_at desc);

create table appointments (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references residents(id),
  staff_id uuid not null references users(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  type text not null default 'visit' check (type in ('visit','meeting','phone','other')),
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_by uuid references users(id),
  check (ends_at > starts_at)
);
create index appointments_time_idx on appointments (starts_at);
create index appointments_staff_idx on appointments (staff_id, starts_at);

create table medications (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references residents(id),
  name text not null check (length(trim(name)) > 0),
  strength text not null default '',
  dose text not null,
  times text[] not null default '{}',
  kind text not null default 'regular' check (kind in ('regular','prn')),
  start_date date not null,
  end_date date,
  prescribed_by text not null default '',
  instructions text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_by uuid references users(id),
  check (end_date is null or end_date >= start_date)
);
create index medications_resident_idx on medications (resident_id);

create table administrations (
  id uuid primary key default gen_random_uuid(),
  medication_id uuid not null references medications(id),
  resident_id uuid not null references residents(id),
  scheduled_date date not null,
  scheduled_time text,
  status text not null check (status in ('given','not_given')),
  reason text not null default '',
  given_by uuid not null references users(id),
  given_at timestamptz not null default now(),
  check (status = 'given' or length(trim(reason)) > 0)
);
create unique index administrations_slot_idx
  on administrations (medication_id, scheduled_date, scheduled_time)
  where scheduled_time is not null;
create index administrations_day_idx on administrations (scheduled_date);

create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid references users(id),
  action text not null,
  entity text not null,
  entity_id uuid,
  resident_id uuid references residents(id),
  details jsonb not null default '{}'
);
create index audit_log_resident_idx on audit_log (resident_id, at desc);
create index audit_log_user_idx on audit_log (user_id, at desc);
`,
  },
];
