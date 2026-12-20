import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, X } from 'lucide-react';
import { api, patch, post, type Medication, type ScheduleSlot } from '../api';
import { useMe } from '../auth';
import { addDays, fmt, localDate } from '../i18n';
import { Chips, Empty, ErrorText, Field, FormModal, Loading, Select } from '../components/ui';

export function MedicationPage() {
  const { t } = useTranslation();
  const today = localDate();
  const [day, setDay] = useState(today);
  return (
    <>
      <div className="page-head">
        <div><h1>{t('medication.title')}</h1><p>{t('medication.subtitle')}</p></div>
        <Chips label={t('medication.date')} value={day} onChange={setDay}
          options={[{ value: addDays(today, -1), label: t('common.yesterday') }, { value: today, label: t('common.today') }]} />
      </div>
      <Schedule day={day} showResident />
    </>
  );
}

/** The medication round for one day: regular doses by time, and PRN medicine below. */
export function Schedule({ day, residentId, showResident }: { day: string; residentId?: string; showResident?: boolean }) {
  const { t } = useTranslation();
  const qs = new URLSearchParams({ date: day, ...(residentId ? { residentId } : {}) });
  const { data, error, isLoading } = useQuery({ queryKey: ['schedule', day, residentId ?? ''], queryFn: () => api<ScheduleSlot[]>(`/medication-schedule?${qs}`) });
  const [notGiven, setNotGiven] = useState<ScheduleSlot | null>(null);
  const qc = useQueryClient();
  const give = useMutation({
    mutationFn: (s: ScheduleSlot) => post('/administrations', { medicationId: s.medicationId, date: day, time: s.time, status: 'given' }),
    onSettled: () => void qc.invalidateQueries(),
  });
  if (isLoading) return <Loading />;
  if (error) return <ErrorText error={error} />;
  const regular = (data ?? []).filter((s) => s.kind === 'regular');
  const prn = (data ?? []).filter((s) => s.kind === 'prn');

  return (
    <div className="stack">
      <ErrorText error={give.error} />
      <section className="card">
        <div className="card-body">
          {regular.length === 0 && <Empty>{t('medication.empty')}</Empty>}
          {regular.map((s) => {
            const done = s.administrations[0];
            return (
              <div className="med-slot" key={`${s.medicationId}-${s.time}`}>
                <div className="med-time">{s.time}</div>
                <div>
                  {showResident && <div className="item-title"><Link to={`/borgere/${s.residentId}/medicin`}>{s.residentName}</Link></div>}
                  <div>{s.name} {s.strength} · {s.dose}</div>
                  {s.instructions && <div className="small muted">{s.instructions}</div>}
                  {done && (
                    <div className="small muted">
                      {t('medication.doneBy', { status: t(done.status === 'given' ? 'medication.given' : 'medication.notGiven'), time: fmt.time(done.givenAt), name: done.givenByName })}
                      {done.reason ? ` – ${done.reason}` : ''}
                    </div>
                  )}
                </div>
                <div className="med-actions">
                  {done ? (
                    <span className={`badge ${done.status === 'given' ? 'success' : 'warning'}`}>{t(done.status === 'given' ? 'medication.given' : 'medication.notGiven')}</span>
                  ) : (
                    <>
                      {s.due ? <span className="badge danger">{t('medication.due')}</span> : <span className="badge neutral">{t('medication.upcoming')}</span>}
                      <button className="btn small" disabled={give.isPending} onClick={() => give.mutate(s)}><Check size={16} aria-hidden="true" />{t('medication.registerGiven')}</button>
                      <button className="btn small secondary" onClick={() => setNotGiven(s)}><X size={16} aria-hidden="true" />{t('medication.registerNotGiven')}</button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {prn.length > 0 && (
        <section className="card">
          <div className="card-head"><h2 className="section-title">{t('medication.prnSection')}</h2></div>
          <div className="card-body">
            {prn.map((s) => (
              <div className="med-slot" key={s.medicationId}>
                <div className="med-time">PN</div>
                <div>
                  {showResident && <div className="item-title"><Link to={`/borgere/${s.residentId}/medicin`}>{s.residentName}</Link></div>}
                  <div>{s.name} {s.strength} · {s.dose}</div>
                  <div className="small muted">
                    {s.administrations.length === 0 ? t('medication.noPrnToday')
                      : s.administrations.map((a) => `${fmt.time(a.givenAt)} (${a.givenByName})`).join(', ')}
                  </div>
                </div>
                <div className="med-actions">
                  <button className="btn small secondary" disabled={give.isPending} onClick={() => give.mutate(s)}><Plus size={16} aria-hidden="true" />{t('medication.giveDose')}</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      {notGiven && <NotGivenForm slot={notGiven} day={day} onClose={() => setNotGiven(null)} />}
    </div>
  );
}

function NotGivenForm({ slot, day, onClose }: { slot: ScheduleSlot; day: string; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const m = useMutation({
    mutationFn: () => post('/administrations', { medicationId: slot.medicationId, date: day, time: slot.time, status: 'not_given', reason }),
    onSuccess: () => { void qc.invalidateQueries(); onClose(); },
  });
  return (
    <FormModal title={`${slot.residentName} – ${slot.name} ${slot.time}`} onClose={onClose} onSubmit={() => m.mutate()} busy={m.isPending} error={m.error}>
      <Field label={t('medication.reasonPrompt')} wide>{(id) => <textarea id={id} className="input" required value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
    </FormModal>
  );
}

/** A resident's medication list. Leaders add, change and stop medicine. */
export function MedicationList({ residentId }: { residentId: string }) {
  const { t } = useTranslation();
  const me = useMe();
  const { data, error, isLoading } = useQuery({ queryKey: ['medications', residentId], queryFn: () => api<Medication[]>(`/residents/${residentId}/medications`) });
  const [editing, setEditing] = useState<Medication | 'new' | null>(null);
  const leader = me.role === 'leader';
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="section-title">{t('medication.list')}</h2>
        {leader ? <button className="btn small" onClick={() => setEditing('new')}><Plus size={16} aria-hidden="true" />{t('medication.new')}</button>
          : <span className="small muted">{t('medication.leaderOnly')}</span>}
      </div>
      <div className="card-body" style={{ overflowX: 'auto' }}>
        {isLoading ? <Loading /> : error ? <ErrorText error={error} /> : !data?.length ? <Empty>{t('medication.empty')}</Empty> : (
          <table className="table">
            <thead><tr>
              <th>{t('medication.name')}</th><th>{t('medication.dose')}</th><th>{t('medication.times')}</th>
              <th>{t('medication.startDate')}</th><th>{t('medication.prescribedBy')}</th><th><span className="sr-only">{t('common.edit')}</span></th>
            </tr></thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.id} style={{ opacity: m.current ? 1 : 0.6 }}>
                  <td><strong>{m.name}</strong> {m.strength}<br />
                    <span className={`badge ${m.current ? (m.kind === 'prn' ? 'info' : '') : 'neutral'}`}>{m.current ? t(`medication.kind_${m.kind}`) : t('medication.ended')}</span></td>
                  <td>{m.dose}{m.instructions && <div className="small muted">{m.instructions}</div>}</td>
                  <td>{m.kind === 'prn' ? '—' : m.times.join(', ')}</td>
                  <td>{fmt.date(m.startDate)}{m.endDate && <> – {fmt.date(m.endDate)}</>}</td>
                  <td>{m.prescribedBy}</td>
                  <td>{leader && <button className="btn small ghost" onClick={() => setEditing(m)}>{t('common.edit')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {editing && <MedicationForm residentId={residentId} med={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function MedicationForm({ residentId, med, onClose }: { residentId: string; med?: Medication; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: med?.name ?? '', strength: med?.strength ?? '', dose: med?.dose ?? '', times: med?.times.join(', ') ?? '08:00',
    kind: med?.kind ?? ('regular' as 'regular' | 'prn'), startDate: med?.startDate ?? localDate(), endDate: med?.endDate ?? '',
    prescribedBy: med?.prescribedBy ?? '', instructions: med?.instructions ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const m = useMutation({
    mutationFn: () => {
      const times = f.kind === 'prn' ? [] : f.times.split(/[,\s]+/).filter(Boolean).map((x) => (x.length === 4 ? `0${x}` : x));
      const body = { ...f, times, endDate: f.endDate || null };
      return med ? patch(`/medications/${med.id}`, body) : post('/medications', { ...body, residentId });
    },
    onSuccess: () => { void qc.invalidateQueries(); onClose(); },
  });
  return (
    <FormModal title={med ? `${med.name} ${med.strength}` : t('medication.new')} onClose={onClose} onSubmit={() => m.mutate()} busy={m.isPending} error={m.error}>
      <Field label={t('medication.name')}>{(id) => <input id={id} className="input" required value={f.name} onChange={(e) => set('name', e.target.value)} />}</Field>
      <Field label={t('medication.strength')}>{(id) => <input id={id} className="input" value={f.strength} onChange={(e) => set('strength', e.target.value)} placeholder="500 mg" />}</Field>
      <Field label={t('medication.dose')}>{(id) => <input id={id} className="input" required value={f.dose} onChange={(e) => set('dose', e.target.value)} placeholder="1 tablet" />}</Field>
      <Field label={t('medication.kind')}>{(id) => (
        <Select id={id} value={f.kind} onChange={(v) => set('kind', v)} options={[{ value: 'regular', label: t('medication.kind_regular') }, { value: 'prn', label: t('medication.kind_prn') }]} />
      )}</Field>
      {f.kind === 'regular' && (
        <Field label={t('medication.times')} hint={t('medication.timesHint')} wide>{(id) => <input id={id} className="input" required value={f.times} onChange={(e) => set('times', e.target.value)} />}</Field>
      )}
      <Field label={t('medication.startDate')}>{(id) => <input id={id} type="date" className="input" required value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />}</Field>
      <Field label={`${t('medication.endDate')} (${t('common.optional')})`}>{(id) => <input id={id} type="date" className="input" min={f.startDate} value={f.endDate} onChange={(e) => set('endDate', e.target.value)} />}</Field>
      <Field label={t('medication.prescribedBy')} wide>{(id) => <input id={id} className="input" value={f.prescribedBy} onChange={(e) => set('prescribedBy', e.target.value)} />}</Field>
      <Field label={t('medication.instructions')} wide>{(id) => <textarea id={id} className="input" rows={2} value={f.instructions} onChange={(e) => set('instructions', e.target.value)} />}</Field>
    </FormModal>
  );
}
