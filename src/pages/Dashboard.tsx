import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, CircleCheck, Pill, Target, Users } from 'lucide-react';
import { api, type Dashboard as DashboardData } from '../api';
import { useMe } from '../auth';
import { fmt, localTime } from '../i18n';
import { Empty, ErrorText, Loading } from '../components/ui';

export function Dashboard() {
  const { t } = useTranslation();
  const me = useMe();
  const { data, error, isLoading } = useQuery({ queryKey: ['dashboard'], queryFn: () => api<DashboardData>('/dashboard'), refetchInterval: 60_000 });
  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorText error={error} />;

  const hour = Number(localTime().slice(0, 2));
  const greeting = hour < 10 ? 'dashboard.greeting' : hour < 18 ? 'dashboard.greetingAfternoon' : 'dashboard.greetingEvening';
  const stats = [
    { to: '/borgere', icon: Users, value: data.counts.residents, label: t('dashboard.residents'), tone: '' },
    { to: '/planlaegning', icon: CalendarClock, value: data.counts.appointmentsToday, label: t('dashboard.appointmentsToday'), tone: 'info' },
    { to: '/maal?status=overdue', icon: Target, value: data.counts.overdueGoals, label: t('dashboard.overdueGoals'), tone: data.counts.overdueGoals ? 'warning' : '' },
    { to: '/medicin', icon: Pill, value: data.counts.missingMedication, label: t('dashboard.missingMedication'), tone: data.counts.missingMedication ? 'danger' : '' },
  ];
  const attention = data.overdueGoals.length + data.missingMedication.length;

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">{fmt.weekday(data.today)}</p>
          <h1>{t(greeting, { name: me.name.split(' ')[0] })}</h1>
          <p>{t('dashboard.subtitle')}</p>
        </div>
      </div>

      <div className="stats">
        {stats.map(({ to, icon: Icon, value, label, tone }) => (
          <Link key={label} to={to} className="card stat">
            <span className={`icon ${tone}`}><Icon size={20} aria-hidden="true" /></span>
            <strong>{value}</strong>
            <span>{label}</span>
          </Link>
        ))}
      </div>

      <div className="dash-grid">
          <section className="card dash-myday" aria-labelledby="myday">
            <div className="card-head">
              <h2 className="section-title" id="myday"><CalendarClock size={18} aria-hidden="true" />{t('dashboard.myDay')}</h2>
              <Link to="/planlaegning?view=myday" className="small">{t('common.seeAll')}</Link>
            </div>
            <div className="card-body">
              {data.myAppointments.length === 0 && <Empty>{t('dashboard.noAppointments')}</Empty>}
              {data.myAppointments.map((a) => (
                <div className="list-item" key={a.id}>
                  <div className="time-col">{fmt.time(a.startsAt)}<small>{fmt.time(a.endsAt)}</small></div>
                  <span className={`bar ${a.type === 'meeting' ? 'info' : a.type === 'phone' ? 'warning' : ''}`} />
                  <div className="grow">
                    <div className="item-title"><Link to={`/borgere/${a.residentId}`}>{a.residentName}</Link></div>
                    <div className="small muted">{a.note || t(`planning.type_${a.type}`)} · {a.residentAddress}</div>
                  </div>
                  <span className="badge neutral">{t(`planning.type_${a.type}`)}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card dash-notes" aria-labelledby="recent">
            <div className="card-head"><h2 className="section-title" id="recent">{t('dashboard.recentNotes')}</h2></div>
            <div className="card-body">
              {data.recentNotes.map((n) => (
                <div className="list-item" key={n.id}>
                  <div className="grow">
                    <div className="row">
                      <span className="item-title"><Link to={`/borgere/${n.residentId}/journal`}>{n.residentName}</Link></span>
                      <span className="badge neutral">{t(`notes.cat_${n.category}`)}</span>
                    </div>
                    <p className="clamp muted small" style={{ marginTop: 4 }}>{n.body}</p>
                    <p className="small muted">{fmt.dateTime(n.occurredAt)} · {n.authorName}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

        <section className="card dash-attention" aria-labelledby="attention">
          <div className="card-head">
            <h2 className="section-title" id="attention">{t('dashboard.attention')}</h2>
            {attention > 0 && <span className="badge warning">{attention}</span>}
          </div>
          <div className="card-body">
            {attention === 0 && <Empty><CircleCheck size={22} aria-hidden="true" /><br />{t('dashboard.allClear')}</Empty>}
            {data.missingMedication.map((m) => (
              <div className="list-item" key={`${m.medicationId}-${m.time}`}>
                <span className="bar warning" />
                <div className="grow">
                  <div className="item-title"><Link to={`/medicin`}>{m.residentName}</Link></div>
                  <div className="small muted">{t('dashboard.medicationDue', { name: `${m.name} ${m.strength}`, time: m.time })}</div>
                </div>
                <span className="badge danger">{t('medication.due')}</span>
              </div>
            ))}
            {data.overdueGoals.map((g) => (
              <div className="list-item" key={g.id}>
                <span className="bar neutral" />
                <div className="grow">
                  <div className="item-title"><Link to={`/borgere/${g.residentId}/maal`}>{g.residentName}</Link></div>
                  <div className="small">{g.title}</div>
                  <div className="small muted">{t('dashboard.followUpWas', { date: fmt.date(g.followUpDate) })}{g.responsibleName ? ` · ${g.responsibleName}` : ''}</div>
                </div>
                <span className="badge warning">{t('goals.overdue')}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
