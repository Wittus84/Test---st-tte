import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, MessageSquare, Plus, UserRound } from 'lucide-react';
import { api, patch, post, type Goal, type GoalNote, type GoalStatus, type Resident, type User } from '../api';
import { addDays, fmt, localDate } from '../i18n';
import { Chips, Empty, ErrorText, Field, FormModal, Loading, Modal, Select } from '../components/ui';

const STATUSES: GoalStatus[] = ['not_started', 'in_progress', 'achieved', 'not_achieved'];
const statusTone: Record<GoalStatus, string> = { not_started: 'neutral', in_progress: 'info', achieved: 'success', not_achieved: 'danger' };

export function Goals() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const residentId = params.get('residentId') ?? '';
  const residents = useQuery({ queryKey: ['residents', '', false], queryFn: () => api<Resident[]>('/residents') });
  const [creating, setCreating] = useState(false);
  const setFilter = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };

  return (
    <>
      <div className="page-head">
        <div><h1>{t('goals.title')}</h1><p>{t('goals.subtitle')}</p></div>
        <button className="btn" onClick={() => setCreating(true)}><Plus size={18} aria-hidden="true" />{t('goals.new')}</button>
      </div>
      <div className="toolbar">
        <div style={{ minWidth: 220 }}>
          <Select value={residentId} onChange={(v) => setFilter('residentId', v)}
            options={[{ value: '', label: `${t('goals.resident')}: ${t('common.all')}` }, ...(residents.data ?? []).map((r) => ({ value: r.id, label: r.name }))]} />
        </div>
        <Chips label={t('goals.status')} value={status} onChange={(v) => setFilter('status', v)} options={[
          { value: '', label: t('common.all') },
          { value: 'overdue', label: t('goals.filterOverdue') },
          ...STATUSES.map((s) => ({ value: s, label: t(`goals.status_${s}`) })),
        ]} />
      </div>
      <GoalList residentId={residentId || undefined} status={status || undefined} showResident />
      {creating && <GoalForm residentId={residentId || undefined} onClose={() => setCreating(false)} />}
    </>
  );
}

/**
 * Goals as a tree: each goal with its sub-goals and actions beneath it. With a status filter the
 * list is flat, because a matching sub-goal may sit under a goal that does not match.
 */
export function GoalList({ residentId, status, showResident }: { residentId?: string; status?: string; showResident?: boolean }) {
  const { t } = useTranslation();
  const qs = new URLSearchParams({ ...(residentId ? { residentId } : {}), ...(status ? { status } : {}) });
  const { data, error, isLoading } = useQuery({ queryKey: ['goals', residentId ?? '', status ?? ''], queryFn: () => api<Goal[]>(`/goals?${qs}`) });
  const [editing, setEditing] = useState<Goal | null>(null);
  const [child, setChild] = useState<{ parent: Goal; kind: 'subgoal' | 'intervention' } | null>(null);
  const [notesFor, setNotesFor] = useState<Goal | null>(null);
  if (isLoading) return <Loading />;
  if (error) return <ErrorText error={error} />;
  if (!data?.length) return <Empty>{t('goals.empty')}</Empty>;

  const flat = !!status;
  const ids = new Set(data.map((g) => g.id));
  const roots = flat ? data : data.filter((g) => !g.parentId || !ids.has(g.parentId));
  const children = (id: string) => data.filter((g) => g.parentId === id);

  const card = (g: Goal, depth: number) => (
    <article key={g.id} className={`card goal ${g.overdue ? 'overdue' : ''}`}>
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <div className="grow">
          <div className="row" style={{ marginBottom: 4 }}>
            <span className="badge neutral">{t(`goals.kind_${g.kind}`)}</span>
            {showResident && depth === 0 && <Link to={`/borgere/${g.residentId}/maal`} className="small">{g.residentName}</Link>}
          </div>
          <h3 style={{ fontSize: 16 }}>{g.title}</h3>
          {g.description && <p className="small muted pre" style={{ marginTop: 4 }}>{g.description}</p>}
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          {g.overdue && <span className="badge warning">{t('goals.overdue')}</span>}
          <span className={`badge ${statusTone[g.status]}`}>{t(`goals.status_${g.status}`)}</span>
        </div>
      </div>
      <div className="goal-meta">
        <span className="row" style={{ gap: 4 }}><UserRound size={15} aria-hidden="true" />{g.responsibleName ?? '—'}</span>
        <span className="row" style={{ gap: 4 }}><CalendarCheck size={15} aria-hidden="true" />{t('goals.followUpDate')}: {fmt.date(g.followUpDate)}</span>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn small secondary" onClick={() => setNotesFor(g)}><MessageSquare size={15} aria-hidden="true" />{t('goals.notes', { count: g.noteCount })}</button>
        <button className="btn small ghost" onClick={() => setEditing(g)}>{t('common.edit')}</button>
        {!flat && g.kind === 'goal' && <button className="btn small ghost" onClick={() => setChild({ parent: g, kind: 'subgoal' })}><Plus size={15} aria-hidden="true" />{t('goals.addSub')}</button>}
        {!flat && g.kind !== 'intervention' && <button className="btn small ghost" onClick={() => setChild({ parent: g, kind: 'intervention' })}><Plus size={15} aria-hidden="true" />{t('goals.addIntervention')}</button>}
      </div>
      {!flat && children(g.id).length > 0 && <div className="goal-children">{children(g.id).map((c) => card(c, depth + 1))}</div>}
    </article>
  );

  return (
    <div>
      {roots.map((g) => card(g, 0))}
      {editing && <GoalForm goal={editing} onClose={() => setEditing(null)} />}
      {child && <GoalForm residentId={child.parent.residentId} parent={child.parent} kind={child.kind} onClose={() => setChild(null)} />}
      {notesFor && <GoalNotes goal={notesFor} onClose={() => setNotesFor(null)} />}
    </div>
  );
}

export function GoalForm({ goal, residentId, parent, kind, onClose }: {
  goal?: Goal; residentId?: string; parent?: Goal; kind?: Goal['kind']; onClose: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api<User[]>('/staff') });
  const residents = useQuery({ queryKey: ['residents', '', false], queryFn: () => api<Resident[]>('/residents'), enabled: !goal && !residentId });
  const today = localDate();
  const [f, setF] = useState({
    residentId: goal?.residentId ?? residentId ?? '',
    title: goal?.title ?? '', description: goal?.description ?? '', responsibleId: goal?.responsibleId ?? '',
    startDate: goal?.startDate ?? today, followUpDate: goal?.followUpDate ?? addDays(today, 28),
    status: goal?.status ?? ('not_started' as GoalStatus),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const effectiveKind = goal?.kind ?? kind ?? 'goal';
  const m = useMutation({
    mutationFn: () => {
      const body = { title: f.title, description: f.description, responsibleId: f.responsibleId || null, startDate: f.startDate, followUpDate: f.followUpDate, status: f.status };
      return goal ? patch(`/goals/${goal.id}`, body)
        : post('/goals', { ...body, residentId: f.residentId, kind: effectiveKind, parentId: parent?.id ?? null });
    },
    onSuccess: () => { void qc.invalidateQueries(); onClose(); },
  });
  const title = goal ? t('common.edit') : t(`goals.kind_${effectiveKind}`) + (parent ? ` – ${parent.title}` : '');
  return (
    <FormModal title={title} onClose={onClose} onSubmit={() => m.mutate()} busy={m.isPending} error={m.error}>
      {!goal && !residentId && (
        <Field label={t('goals.resident')} wide>{(id) => (
          <Select id={id} required value={f.residentId} onChange={(v) => set('residentId', v)}
            options={[{ value: '', label: '—' }, ...(residents.data ?? []).map((r) => ({ value: r.id, label: r.name }))]} />
        )}</Field>
      )}
      <Field label={t('goals.titleField')} wide>{(id) => <input id={id} className="input" required value={f.title} onChange={(e) => set('title', e.target.value)} />}</Field>
      <Field label={t('goals.description')} wide>{(id) => <textarea id={id} className="input" rows={3} value={f.description} onChange={(e) => set('description', e.target.value)} />}</Field>
      <Field label={t('goals.responsible')}>{(id) => (
        <Select id={id} value={f.responsibleId} onChange={(v) => set('responsibleId', v)}
          options={[{ value: '', label: '—' }, ...(staff.data ?? []).filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }))]} />
      )}</Field>
      <Field label={t('goals.status')}>{(id) => (
        <Select id={id} value={f.status} onChange={(v) => set('status', v)} options={STATUSES.map((s) => ({ value: s, label: t(`goals.status_${s}`) }))} />
      )}</Field>
      <Field label={t('goals.startDate')}>{(id) => <input id={id} type="date" className="input" required value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />}</Field>
      <Field label={t('goals.followUpDate')}>{(id) => <input id={id} type="date" className="input" required min={f.startDate} value={f.followUpDate} onChange={(e) => set('followUpDate', e.target.value)} />}</Field>
    </FormModal>
  );
}

function GoalNotes({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const notes = useQuery({ queryKey: ['goal-notes', goal.id], queryFn: () => api<GoalNote[]>(`/goals/${goal.id}/notes`) });
  const m = useMutation({
    mutationFn: () => post(`/goals/${goal.id}/notes`, { body }),
    onSuccess: () => { setBody(''); void qc.invalidateQueries(); },
  });
  return (
    <Modal title={`${t('goals.followUpNotes')} – ${goal.title}`} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <ErrorText error={m.error} />
        <Field label={t('goals.addFollowUp')}>{(id) => <textarea id={id} className="input" required value={body} onChange={(e) => setBody(e.target.value)} />}</Field>
        <div><button className="btn" disabled={m.isPending || !body.trim()}>{t('common.save')}</button></div>
      </form>
      <div style={{ marginTop: 16 }}>
        {notes.isLoading ? <Loading /> : !notes.data?.length ? <Empty>{t('common.none')}</Empty> : notes.data.map((n) => (
          <div className="list-item" key={n.id}>
            <div className="grow">
              <p className="pre">{n.body}</p>
              <p className="small muted">{fmt.dateTime(n.createdAt)} · {n.authorName}</p>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
