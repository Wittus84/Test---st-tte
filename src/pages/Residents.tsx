import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Home, MapPin, Plus, Search, UserRound } from 'lucide-react';
import { api, patch, post, type Resident, type User } from '../api';
import { useMe } from '../auth';
import { age, fmt } from '../i18n';
import { Avatar, Empty, ErrorText, Field, FormModal, Loading, Select } from '../components/ui';

export function Residents() {
  const { t } = useTranslation();
  const me = useMe();
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [creating, setCreating] = useState(false);
  const { data, error, isLoading } = useQuery({
    queryKey: ['residents', q, showAll],
    queryFn: () => api<Resident[]>(`/residents?${new URLSearchParams({ ...(q ? { q } : {}), ...(showAll ? { all: '1' } : {}) })}`),
    placeholderData: (prev) => prev,
  });

  return (
    <>
      <div className="page-head">
        <div><h1>{t('residents.title')}</h1><p>{t('residents.subtitle')}</p></div>
        {me.role === 'leader' && <button className="btn" onClick={() => setCreating(true)}><Plus size={18} aria-hidden="true" />{t('residents.new')}</button>}
      </div>
      <div className="toolbar">
        <div className="search">
          <Search size={18} aria-hidden="true" />
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder={t('residents.searchPlaceholder')} aria-label={t('residents.searchPlaceholder')} />
        </div>
        <label className="checkbox"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />{t('residents.showInactive')}</label>
      </div>
      {isLoading ? <Loading /> : error ? <ErrorText error={error} /> : !data?.length ? <Empty>{t('common.none')}</Empty> : (
        <div className="resident-grid">
          {data.map((r) => (
            <Link key={r.id} to={`/borgere/${r.id}`} className="card resident-card">
              <div className="row">
                <Avatar name={r.name} />
                <div className="grow">
                  <h2>{r.name}</h2>
                  <span className="small muted">{t('residents.age', { age: age(r.birthDate) })} · {fmt.date(r.birthDate)}</span>
                </div>
              </div>
              <div className="detail"><MapPin size={16} aria-hidden="true" />{r.address || '—'}</div>
              <div className="detail"><Home size={16} aria-hidden="true" />{t(`residents.type_${r.supportType}`)} · {r.provision || '—'}</div>
              <div className="detail"><UserRound size={16} aria-hidden="true" />{r.primaryStaffName ?? t('residents.noContact')}</div>
              {!r.active && <span className="badge neutral">{t('residents.inactive')}</span>}
            </Link>
          ))}
        </div>
      )}
      {creating && <ResidentForm onClose={() => setCreating(false)} />}
    </>
  );
}

export function ResidentForm({ resident, onClose }: { resident?: Resident; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api<User[]>('/staff') });
  const [f, setF] = useState({
    name: resident?.name ?? '', birthDate: resident?.birthDate ?? '', address: resident?.address ?? '',
    contacts: resident?.contacts ?? '', primaryStaffId: resident?.primaryStaffId ?? '', provision: resident?.provision ?? '',
    supportType: resident?.supportType ?? 'home', active: resident?.active ?? true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f, primaryStaffId: f.primaryStaffId || null };
      return resident ? patch(`/residents/${resident.id}`, body) : post('/residents', body);
    },
    onSuccess: () => { void qc.invalidateQueries(); onClose(); },
  });
  return (
    <FormModal title={resident ? t('residents.edit') : t('residents.new')} onClose={onClose} onSubmit={() => m.mutate()} busy={m.isPending} error={m.error}>
      <Field label={t('residents.name')}>{(id) => <input id={id} className="input" required value={f.name} onChange={(e) => set('name', e.target.value)} />}</Field>
      <Field label={t('residents.birthDate')}>{(id) => <input id={id} className="input" type="date" required value={f.birthDate} onChange={(e) => set('birthDate', e.target.value)} />}</Field>
      <Field label={t('residents.address')} wide>{(id) => <input id={id} className="input" value={f.address} onChange={(e) => set('address', e.target.value)} />}</Field>
      <Field label={t('residents.contacts')} wide>{(id) => <textarea id={id} className="input" rows={3} value={f.contacts} onChange={(e) => set('contacts', e.target.value)} />}</Field>
      <Field label={t('residents.primaryStaff')}>{(id) => (
        <Select id={id} value={f.primaryStaffId} onChange={(v) => set('primaryStaffId', v)}
          options={[{ value: '', label: '—' }, ...(staff.data ?? []).filter((s) => s.active).map((s) => ({ value: s.id, label: s.name }))]} />
      )}</Field>
      <Field label={t('residents.supportType')}>{(id) => (
        <Select id={id} value={f.supportType} onChange={(v) => set('supportType', v)}
          options={[{ value: 'home', label: t('residents.type_home') }, { value: 'residence', label: t('residents.type_residence') }]} />
      )}</Field>
      <Field label={t('residents.provision')} wide>{(id) => <input id={id} className="input" value={f.provision} onChange={(e) => set('provision', e.target.value)} placeholder="§85 · …" />}</Field>
      {resident && (
        <label className="checkbox field wide"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} />{t('residents.active')}</label>
      )}
    </FormModal>
  );
}
