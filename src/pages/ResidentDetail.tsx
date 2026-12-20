import { useState } from 'react';
import { NavLink, Route, Routes, useParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil, Plus } from 'lucide-react';
import { api, patch, post, type Activity, type Appointment, type Note, type NoteCategory, type Observation, type Resident } from '../api';
import { useMe } from '../auth';
import { addDays, age, fmt, localDate, zonedIso } from '../i18n';
import { Avatar, Chips, Empty, ErrorText, Field, FormModal, Loading, Select } from '../components/ui';
import { ResidentForm } from './Residents';
import { GoalForm, GoalList } from './Goals';
import { MedicationList, Schedule } from './Medication';
import { AppointmentForm } from './Planning';

const CATEGORIES: NoteCategory[] = ['daily', 'wellbeing', 'health', 'contact', 'other'];
const OBS_KINDS = ['general', 'sleep', 'food', 'mood', 'pain', 'other'] as const;

export function ResidentDetail() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const me = useMe();
  const [editing, setEditing] = useState(false);
  const { data: r, error, isLoading } = useQuery({ queryKey: ['resident', id], queryFn: () => api<Resident>(`/residents/${id}`) });
  if (isLoading) return <Loading />;
  if (error || !r) return <ErrorText error={error} />;

  const tabs = [
    { to: '', label: t('tabs.overview'), end: true }, { to: 'journal', label: t('tabs.journal') },
    { to: 'observationer', label: t('tabs.observations') }, { to: 'maal', label: t('tabs.goals') },
    { to: 'medicin', label: t('tabs.medication') }, { to: 'aftaler', label: t('tabs.appointments') },
    { to: 'aktivitet', label: t('tabs.activity') },
  ];

  return (
    <>
      <Link to="/borgere" className="btn ghost small" style={{ marginBottom: 12, paddingLeft: 4 }}><ArrowLeft size={16} aria-hidden="true" />{t('nav.residents')}</Link>
      <div className="page-head">
        <div className="resident-head">
          <Avatar name={r.name} size="lg" />
          <div>
            <h1>{r.name}</h1>
            <p>{t('residents.age', { age: age(r.birthDate) })} · {t(`residents.type_${r.supportType}`)} · {r.provision || '—'}</p>
          </div>
        </div>
        <div className="row">
          {!r.active && <span className="badge neutral">{t('residents.inactive')}</span>}
          {me.role === 'leader' && <button className="btn secondary" onClick={() => setEditing(true)}><Pencil size={16} aria-hidden="true" />{t('residents.edit')}</button>}
        </div>
      </div>
      <nav className="tabs" aria-label={r.name}>
        {tabs.map((tab) => (
          <NavLink key={tab.to} to={`/borgere/${r.id}${tab.to ? `/${tab.to}` : ''}`} end={tab.end}>{tab.label}</NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<Overview r={r} />} />
        <Route path="journal" element={<Journal residentId={r.id} />} />
        <Route path="observationer" element={<Observations residentId={r.id} />} />
        <Route path="maal" element={<ResidentGoals residentId={r.id} />} />
        <Route path="medicin" element={<ResidentMedication residentId={r.id} />} />
        <Route path="aftaler" element={<ResidentAppointments residentId={r.id} />} />
        <Route path="aktivitet" element={<ActivityLog residentId={r.id} />} />
      </Routes>
      {editing && <ResidentForm resident={r} onClose={() => setEditing(false)} />}
    </>
  );
}

function Overview({ r }: { r: Resident }) {
  const { t } = useTranslation();
  const rows = [
    [t('residents.name'), r.name], [t('residents.birthDate'), fmt.date(r.birthDate)],
    [t('residents.address'), r.address || '—'], [t('residents.primaryStaff'), r.primaryStaffName ?? t('residents.noContact')],
    [t('residents.supportType'), t(`residents.type_${r.supportType}`)], [t('residents.provision'), r.provision || '—'],
    [t('residents.contacts'), r.contacts || '—'],
  ];
  return (
    <section className="card"><div className="card-body">
      <dl className="dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </div></section>
  );
}

function Journal({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const [category, setCategory] = useState<NoteCategory | ''>('');
  const [editing, setEditing] = useState<Note | 'new' | null>(null);
  const { data, error, isLoading } = useQuery({
    queryKey: ['notes', residentId, category],
    queryFn: () => api<Note[]>(`/residents/${residentId}/notes${category ? `?category=${category}` : ''}`),
  });
  return (
    <>
      <div className="toolbar">
        <Chips label={t('notes.category')} value={category} onChange={setCategory}
          options={[{ value: '', label: t('common.all') }, ...CATEGORIES.map((c) => ({ value: c, label: t(`notes.cat_${c}`) }))]} />
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setEditing('new')}><Plus size={18} aria-hidden="true" />{t('notes.new')}</button>
      </div>
      <section className="card"><div className="card-body">
        {isLoading ? <Loading /> : error ? <ErrorText error={error} /> : !data?.length ? <Empty>{t('notes.empty')}</Empty> : data.map((n) => (
          <article className="list-item" key={n.id}>
            <div className="grow">
              <div className="spread">
                <div className="row">
                  <strong>{fmt.dateTime(n.occurredAt)}</strong>
                  <span className="badge neutral">{t(`notes.cat_${n.category}`)}</span>
                </div>
                {n.authorId === me.id && <button className="btn small ghost" onClick={() => setEditing(n)}>{t('common.edit')}</button>}
              </div>
              <p className="pre" style={{ marginTop: 6 }}>{n.body}</p>
              <p className="small muted">{n.authorName}{new Date(n.updatedAt).getTime() - new Date(n.createdAt).getTime() > 1000 ? ` · ${t('notes.edited')} ${fmt.dateTime(n.updatedAt)}` : ''}</p>
            </div>
          </article>
        ))}
      </div></section>
      {editing && <NoteForm residentId={residentId} note={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function toLocalInput(iso: string) {
  const d = new Date(iso);
  return `${localDate(d)}T${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen', hour: '2-digit', minute: '2-digit' }).format(d)}`;
}

function NoteForm({ residentId, note, onClose }: { residentId: string; note?: Note; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [f, setF] = useState({ category: note?.category ?? ('daily' as NoteCategory), body: note?.body ?? '', occurredAt: toLocalInput(note?.occurredAt ?? new Date().toISOString()) });
  const m = useMutation({
    mutationFn: () => {
      const [d, tm] = f.occurredAt.split('T');
      const body = { category: f.category, body: f.body, occurredAt: zonedIso(d, tm.slice(0, 5)) };
      return note ? patch(`/notes/${note.id}`, body) : post(`/residents/${residentId}/notes`, body);
    },
    onSuccess: () => { void qc.invalidateQueries(); onClose(); },
  });
  return (
    <FormModal title={note ? t('common.edit') : t('notes.new')} onClose={onClose} onSubmit={() => m.mutate()} busy={m.isPending} error={m.error}>
      <Field label={t('notes.category')}>{(id) => (
        <Select id={id} value={f.category} onChange={(v) => setF({ ...f, category: v })} options={CATEGORIES.map((c) => ({ value: c, label: t(`notes.cat_${c}`) }))} />
      )}</Field>
      <Field label={t('notes.occurredAt')}>{(id) => (
        <input id={id} type="datetime-local" className="input" required max={toLocalInput(new Date().toISOString())} value={f.occurredAt} onChange={(e) => setF({ ...f, occurredAt: e.target.value })} />
      )}</Field>
      <Field label={t('notes.body')} wide hint={note ? t('notes.editHint') : undefined}>{(id) => (
        <textarea id={id} className="input" rows={7} required value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
      )}</Field>
    </FormModal>
  );
}

function Observations({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [kind, setKind] = useState<(typeof OBS_KINDS)[number]>('general');
  const [body, setBody] = useState('');
  const { data, error, isLoading } = useQuery({ queryKey: ['observations', residentId], queryFn: () => api<Observation[]>(`/residents/${residentId}/observations`) });
  const m = useMutation({
    mutationFn: () => post(`/residents/${residentId}/observations`, { kind, body }),
    onSuccess: () => { setBody(''); void qc.invalidateQueries({ queryKey: ['observations', residentId] }); },
  });
  return (
    <div className="stack">
      <section className="card"><form className="card-body stack" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <h2 className="section-title">{t('observations.new')}</h2>
        <ErrorText error={m.error} />
        <div className="form-grid">
          <Field label={t('observations.kind')}>{(id) => (
            <Select id={id} value={kind} onChange={setKind} options={OBS_KINDS.map((k) => ({ value: k, label: t(`observations.kind_${k}`) }))} />
          )}</Field>
          <Field label={t('observations.body')}>{(id) => <input id={id} className="input" required value={body} onChange={(e) => setBody(e.target.value)} />}</Field>
        </div>
        <div><button className="btn" disabled={m.isPending || !body.trim()}>{t('common.save')}</button></div>
      </form></section>
      <section className="card"><div className="card-body">
        {isLoading ? <Loading /> : error ? <ErrorText error={error} /> : !data?.length ? <Empty>{t('observations.empty')}</Empty> : data.map((o) => (
          <div className="list-item" key={o.id}>
            <div className="time-col" style={{ width: 110 }}>{fmt.date(o.occurredAt, { day: 'numeric', month: 'short' })}<small>{fmt.time(o.occurredAt)}</small></div>
            <div className="grow">
              <span className="badge neutral">{t(`observations.kind_${o.kind}`)}</span>
              <p style={{ marginTop: 4 }}>{o.body}</p>
              <p className="small muted">{o.authorName}</p>
            </div>
          </div>
        ))}
      </div></section>
    </div>
  );
}

function ResidentGoals({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <div className="toolbar"><button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setCreating(true)}><Plus size={18} aria-hidden="true" />{t('goals.new')}</button></div>
      <GoalList residentId={residentId} />
      {creating && <GoalForm residentId={residentId} onClose={() => setCreating(false)} />}
    </>
  );
}

function ResidentMedication({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  return (
    <div className="stack">
      <h2 className="section-title">{t('common.today')} · {fmt.weekday(localDate())}</h2>
      <Schedule day={localDate()} residentId={residentId} />
      <MedicationList residentId={residentId} />
    </div>
  );
}

function ResidentAppointments({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  const today = localDate();
  const [editing, setEditing] = useState<Appointment | 'new' | null>(null);
  const qs = new URLSearchParams({ from: zonedIso(addDays(today, -14), '00:00'), to: zonedIso(addDays(today, 42), '00:00'), residentId });
  const { data, error, isLoading } = useQuery({ queryKey: ['appointments', 'resident', residentId], queryFn: () => api<Appointment[]>(`/appointments?${qs}`) });
  return (
    <>
      <div className="toolbar"><button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setEditing('new')}><Plus size={18} aria-hidden="true" />{t('planning.new')}</button></div>
      <section className="card"><div className="card-body">
        {isLoading ? <Loading /> : error ? <ErrorText error={error} /> : !data?.length ? <Empty>{t('planning.empty')}</Empty> : data.map((a) => (
          <div className="list-item" key={a.id} style={{ opacity: a.endsAt < new Date().toISOString() ? 0.65 : 1 }}>
            <div className="time-col" style={{ width: 120 }}>{fmt.date(a.startsAt, { weekday: 'short', day: 'numeric', month: 'short' })}<small>{fmt.time(a.startsAt)}–{fmt.time(a.endsAt)}</small></div>
            <div className="grow">
              <div className="item-title">{t(`planning.type_${a.type}`)} · {a.staffName}</div>
              {a.note && <div className="small muted">{a.note}</div>}
            </div>
            <button className="btn small ghost" onClick={() => setEditing(a)}>{t('common.edit')}</button>
          </div>
        ))}
      </div></section>
      {editing && <AppointmentForm appointment={editing === 'new' ? undefined : editing} residentId={residentId} onClose={() => setEditing(null)} />}
    </>
  );
}

function ActivityLog({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const { data, error, isLoading } = useQuery({ queryKey: ['activity', residentId], queryFn: () => api<Activity[]>(`/residents/${residentId}/activity`) });
  return (
    <section className="card"><div className="card-body">
      {me.role === 'leader' && <p className="small muted" style={{ marginBottom: 8 }}>{t('activity.viewsLeaderOnly')}</p>}
      {isLoading ? <Loading /> : error ? <ErrorText error={error} /> : !data?.length ? <Empty>{t('activity.empty')}</Empty> : data.map((a) => (
        <div className="list-item" key={a.id}>
          <div className="time-col" style={{ width: 130 }}>{fmt.dateTime(a.at)}</div>
          <div className="grow">
            <strong>{a.userName ?? t('common.unknown')}</strong>{' '}
            {t(`activity.action_${a.action}`)}{a.action !== 'view' ? ` ${t(`activity.entity_${a.entity}`, { defaultValue: a.entity })}` : ''}
          </div>
        </div>
      ))}
    </div></section>
  );
}
