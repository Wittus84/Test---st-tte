import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { api, del, patch, post, type Appointment, type Resident, type User } from '../api';
import { useMe } from '../auth';
import { addDays, fmt, isoWeek, localDate, localTime, mondayOf, zonedIso } from '../i18n';
import { Chips, Empty, ErrorText, Field, FormModal, Loading, Select } from '../components/ui';

type View = 'week' | 'day' | 'myday';

export function Planning() {
  const { t } = useTranslation();
  const me = useMe();
  const today = localDate();
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') as View) || 'week';
  const [anchor, setAnchor] = useState(today);
  const [staffId, setStaffId] = useState('');
  const [editing, setEditing] = useState<Appointment | { date: string } | null>(null);
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api<User[]>('/staff') });

  const days = view === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(mondayOf(anchor), i)) : [view === 'myday' ? today : anchor];
  const from = zonedIso(days[0], '00:00');
  const to = zonedIso(addDays(days[days.length - 1], 1), '00:00');
  const who = view === 'myday' ? me.id : staffId;
  const qs = new URLSearchParams({ from, to, ...(who ? { staffId: who } : {}) });
  const { data, error, isLoading } = useQuery({ queryKey: ['appointments', from, to, who], queryFn: () => api<Appointment[]>(`/appointments?${qs}`) });
  const step = view === 'week' ? 7 : 1;
  const onDay = (d: string) => (data ?? []).filter((a) => localDate(new Date(a.startsAt)) === d);

  return (
    <>
      <div className="page-head">
        <div><h1>{t('planning.title')}</h1><p>{t('planning.subtitle')}</p></div>
        <button className="btn" onClick={() => setEditing({ date: view === 'week' ? (days.includes(today) ? today : days[0]) : days[0] })}>
          <Plus size={18} aria-hidden="true" />{t('planning.new')}
        </button>
      </div>
      <div className="toolbar">
        <Chips label={t('planning.title')} value={view} onChange={(v) => setParams({ view: v }, { replace: true })} options={[
          { value: 'week', label: t('planning.week') }, { value: 'day', label: t('planning.day') }, { value: 'myday', label: t('planning.myDay') },
        ]} />
        {view !== 'myday' && (
          <>
            <div className="row">
              <button className="icon-btn" onClick={() => setAnchor(addDays(anchor, -step))} aria-label={t('common.previous')}><ChevronLeft size={18} /></button>
              <button className="btn secondary small" onClick={() => setAnchor(today)}>{view === 'week' ? t('common.thisWeek') : t('common.today')}</button>
              <button className="icon-btn" onClick={() => setAnchor(addDays(anchor, step))} aria-label={t('common.next')}><ChevronRight size={18} /></button>
            </div>
            <strong>{view === 'week' ? `${t('planning.weekNo', { n: isoWeek(days[0]) })} · ${fmt.date(days[0], { day: 'numeric', month: 'short' })} – ${fmt.date(days[6])}` : fmt.weekday(days[0])}</strong>
            <div style={{ minWidth: 200, marginLeft: 'auto' }}>
              <Select value={staffId} onChange={setStaffId}
                options={[{ value: '', label: t('planning.allStaff') }, ...(staff.data ?? []).filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }))]} />
            </div>
          </>
        )}
        {view === 'myday' && <strong>{fmt.weekday(today)} · {me.name}</strong>}
      </div>

      {isLoading ? <Loading /> : error ? <ErrorText error={error} /> : view === 'week' ? (
        <div className="card week" role="grid" aria-label={t('planning.week')}>
          {days.map((d) => (
            <div key={d} className={`day-col ${d === today ? 'today' : ''}`} role="gridcell">
              <h3>{fmt.date(d, { weekday: 'short' })}<b>{Number(d.slice(8))}</b></h3>
              {onDay(d).map((a) => (
                <button key={a.id} className={`event ${a.type}`} onClick={() => setEditing(a)}>
                  <b>{fmt.time(a.startsAt)}–{fmt.time(a.endsAt)}</b>
                  {a.residentName}<br /><span className="muted">{a.staffName}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <section className="card"><div className="card-body">
          {!onDay(days[0]).length && <Empty>{t('planning.empty')}</Empty>}
          {onDay(days[0]).map((a) => (
            <div className="list-item" key={a.id}>
              <div className="time-col">{fmt.time(a.startsAt)}<small>{fmt.time(a.endsAt)}</small></div>
              <span className={`bar ${a.type === 'meeting' ? 'info' : a.type === 'phone' ? 'warning' : ''}`} />
              <div className="grow">
                <div className="item-title"><Link to={`/borgere/${a.residentId}`}>{a.residentName}</Link></div>
                <div className="small muted">{a.residentAddress}</div>
                {a.note && <div className="small">{a.note}</div>}
                {view !== 'myday' && <div className="small muted">{a.staffName}</div>}
              </div>
              <button className="btn small ghost" onClick={() => setEditing(a)}>{t('common.edit')}</button>
            </div>
          ))}
        </div></section>
      )}
      {editing && <AppointmentForm appointment={'id' in editing ? editing : undefined} date={'date' in editing ? editing.date : undefined}
        defaultStaffId={who || me.id} onClose={() => setEditing(null)} />}
    </>
  );
}

export function AppointmentForm({ appointment: a, date, residentId, defaultStaffId, onClose }: {
  appointment?: Appointment; date?: string; residentId?: string; defaultStaffId?: string; onClose: () => void;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api<User[]>('/staff') });
  const residents = useQuery({ queryKey: ['residents', '', false], queryFn: () => api<Resident[]>('/residents') });
  const [f, setF] = useState({
    residentId: a?.residentId ?? residentId ?? '', staffId: a?.staffId ?? defaultStaffId ?? me.id,
    date: a ? localDate(new Date(a.startsAt)) : date ?? localDate(),
    start: a ? localTime(new Date(a.startsAt)) : '09:00', end: a ? localTime(new Date(a.endsAt)) : '10:00',
    type: a?.type ?? ('visit' as Appointment['type']), note: a?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const save = useMutation({
    mutationFn: () => {
      const body = { residentId: f.residentId, staffId: f.staffId, startsAt: zonedIso(f.date, f.start), endsAt: zonedIso(f.date, f.end), type: f.type, note: f.note };
      return a ? patch(`/appointments/${a.id}`, body) : post('/appointments', body);
    },
    onSuccess: () => { void qc.invalidateQueries(); onClose(); },
  });
  const remove = useMutation({
    mutationFn: () => del(`/appointments/${a!.id}`),
    onSuccess: () => { void qc.invalidateQueries(); onClose(); },
  });
  return (
    <FormModal title={a ? `${a.residentName} · ${fmt.date(a.startsAt)}` : t('planning.new')} onClose={onClose}
      onSubmit={() => save.mutate()} busy={save.isPending} error={save.error ?? remove.error}>
      <Field label={t('planning.resident')}>{(id) => (
        <Select id={id} required value={f.residentId} onChange={(v) => set('residentId', v)}
          options={[{ value: '', label: '—' }, ...(residents.data ?? []).map((r) => ({ value: r.id, label: r.name }))]} />
      )}</Field>
      <Field label={t('planning.staff')}>{(id) => (
        <Select id={id} required value={f.staffId} onChange={(v) => set('staffId', v)}
          options={(staff.data ?? []).filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }))} />
      )}</Field>
      <Field label={t('planning.date')}>{(id) => <input id={id} type="date" className="input" required value={f.date} onChange={(e) => set('date', e.target.value)} />}</Field>
      <Field label={t('planning.type')}>{(id) => (
        <Select id={id} value={f.type} onChange={(v) => set('type', v)}
          options={(['visit', 'meeting', 'phone', 'other'] as const).map((v) => ({ value: v, label: t(`planning.type_${v}`) }))} />
      )}</Field>
      <Field label={t('planning.start')}>{(id) => <input id={id} type="time" className="input" required value={f.start} onChange={(e) => set('start', e.target.value)} />}</Field>
      <Field label={t('planning.end')}>{(id) => <input id={id} type="time" className="input" required value={f.end} onChange={(e) => set('end', e.target.value)} />}</Field>
      <Field label={t('planning.note')} wide>{(id) => <textarea id={id} className="input" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} />}</Field>
      {a && me.role === 'leader' && (
        <div className="field wide">
          <button type="button" className="btn danger small" style={{ alignSelf: 'flex-start' }}
            onClick={() => window.confirm(t('planning.confirmDelete')) && remove.mutate()}>{t('common.delete')}</button>
        </div>
      )}
    </FormModal>
  );
}
