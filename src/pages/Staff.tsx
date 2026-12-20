import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, patch, post, type Role, type User } from '../api';
import { useAuth, useMe } from '../auth';
import { Avatar, ErrorText, Field, FormModal, Loading, Select } from '../components/ui';

export function Staff() {
  const { t } = useTranslation();
  const me = useMe();
  const qc = useQueryClient();
  const { data, error, isLoading } = useQuery({ queryKey: ['staff'], queryFn: () => api<User[]>('/staff') });
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const toggle = useMutation({
    mutationFn: (u: User) => patch(`/staff/${u.id}`, { active: !u.active }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['staff'] }),
  });
  return (
    <>
      <div className="page-head">
        <div><h1>{t('staff.title')}</h1><p>{t('staff.subtitle')}</p></div>
        <button className="btn" onClick={() => setEditing('new')}><Plus size={18} aria-hidden="true" />{t('staff.new')}</button>
      </div>
      <ErrorText error={toggle.error} />
      <section className="card"><div className="card-body" style={{ overflowX: 'auto' }}>
        {isLoading ? <Loading /> : error ? <ErrorText error={error} /> : (
          <table className="table">
            <thead><tr><th>{t('staff.name')}</th><th>{t('staff.role')}</th><th>{t('staff.active')}</th><th><span className="sr-only">{t('common.edit')}</span></th></tr></thead>
            <tbody>
              {data!.map((u) => (
                <tr key={u.id} style={{ opacity: u.active ? 1 : 0.6 }}>
                  <td><div className="row"><Avatar name={u.name} /><div><strong>{u.name}</strong>{u.id === me.id && <span className="muted"> ({t('staff.you')})</span>}<div className="small muted">{u.title} · {u.email}</div></div></div></td>
                  <td><span className={`badge ${u.role === 'leader' ? 'info' : 'neutral'}`}>{t(`staff.role_${u.role}`)}</span></td>
                  <td>{u.active ? t('staff.active') : t('staff.inactive')}</td>
                  <td>
                    <div className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn small ghost" onClick={() => setEditing(u)}>{t('common.edit')}</button>
                      {u.id !== me.id && (
                        <button className="btn small secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(u)}>{u.active ? t('staff.deactivate') : t('staff.activate')}</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div></section>
      {editing && <StaffForm user={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function StaffForm({ user, onClose }: { user?: User; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: user?.name ?? '', email: user?.email ?? '', title: user?.title ?? '', role: user?.role ?? ('staff' as Role), password: '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const m = useMutation({
    mutationFn: () => {
      const { password, ...rest } = f;
      return user ? patch(`/staff/${user.id}`, password ? f : rest) : post('/staff', f);
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['staff'] }); onClose(); },
  });
  return (
    <FormModal title={user ? user.name : t('staff.new')} onClose={onClose} onSubmit={() => m.mutate()} busy={m.isPending} error={m.error}>
      <Field label={t('staff.name')}>{(id) => <input id={id} className="input" required value={f.name} onChange={(e) => set('name', e.target.value)} />}</Field>
      <Field label={t('staff.titleField')}>{(id) => <input id={id} className="input" value={f.title} onChange={(e) => set('title', e.target.value)} />}</Field>
      <Field label={t('staff.email')}>{(id) => <input id={id} type="email" className="input" required value={f.email} onChange={(e) => set('email', e.target.value)} />}</Field>
      <Field label={t('staff.role')}>{(id) => (
        <Select id={id} value={f.role} onChange={(v) => set('role', v)} options={[{ value: 'staff', label: t('staff.role_staff') }, { value: 'leader', label: t('staff.role_leader') }]} />
      )}</Field>
      <Field label={user ? `${t('staff.resetPassword')} (${t('common.optional')})` : t('staff.password')} hint={t('staff.passwordHint')} wide>{(id) => (
        <input id={id} type="password" autoComplete="new-password" className="input" required={!user} value={f.password} onChange={(e) => set('password', e.target.value)} />
      )}</Field>
    </FormModal>
  );
}

export function Account() {
  const { t } = useTranslation();
  const me = useMe();
  const { logout } = useAuth();
  const [f, setF] = useState({ current: '', next: '' });
  const [done, setDone] = useState(false);
  const m = useMutation({
    mutationFn: () => post('/auth/password', f),
    onSuccess: () => { setDone(true); setF({ current: '', next: '' }); },
  });
  return (
    <>
      <div className="page-head">
        <div className="resident-head"><Avatar name={me.name} size="lg" /><div><h1>{me.name}</h1><p>{me.title} · {me.email} · {t(`staff.role_${me.role}`)}</p></div></div>
        <button className="btn secondary" onClick={logout}>{t('nav.signOut')}</button>
      </div>
      <section className="card" style={{ maxWidth: 560 }}>
        <form className="card-body stack" onSubmit={(e) => { e.preventDefault(); setDone(false); m.mutate(); }}>
          <h2 className="section-title">{t('account.changePassword')}</h2>
          <ErrorText error={m.error} />
          {done && <div className="notice" role="status">{t('account.changed')}</div>}
          <Field label={t('account.current')}>{(id) => <input id={id} type="password" autoComplete="current-password" className="input" required value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />}</Field>
          <Field label={t('account.next')} hint={t('staff.passwordHint')}>{(id) => <input id={id} type="password" autoComplete="new-password" className="input" required value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />}</Field>
          <div><button className="btn" disabled={m.isPending}>{t('common.save')}</button></div>
        </form>
      </section>
      {me.role === 'leader' && <p style={{ marginTop: 16 }}><a href="/medarbejdere">{t('nav.staff')} →</a></p>}
    </>
  );
}
