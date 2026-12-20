import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, HeartHandshake, LayoutDashboard, LogOut, Pill, Target, TriangleAlert, Users, UserCog, UserRound } from 'lucide-react';
import { IS_DEMO, api, type Dashboard } from '../api';
import { useAuth, useMe } from '../auth';
import { setLanguage, type Lang } from '../i18n';
import { Avatar } from './ui';

export function LanguageSwitch() {
  const { i18n } = useTranslation();
  const langs: Lang[] = ['da', 'en'];
  return (
    <div className="lang-switch" role="group" aria-label="Sprog / Language">
      {langs.map((l) => (
        <button key={l} type="button" aria-pressed={i18n.language === l} onClick={() => setLanguage(l)}>{l.toUpperCase()}</button>
      ))}
    </div>
  );
}

export function Layout() {
  const { t } = useTranslation();
  const { logout, demoMode } = useAuth();
  const me = useMe();
  const location = useLocation();
  // Badge counts in the menu come from the dashboard summary.
  const { data } = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/dashboard') });

  const items = [
    { to: '/', label: t('nav.dashboard'), icon: LayoutDashboard, end: true },
    { to: '/borgere', label: t('nav.residents'), icon: Users },
    { to: '/maal', label: t('nav.goals'), icon: Target, count: data?.counts.overdueGoals },
    { to: '/planlaegning', label: t('nav.planning'), icon: CalendarDays },
    { to: '/medicin', label: t('nav.medication'), icon: Pill, count: data?.counts.missingMedication },
  ];
  const current = [...items].reverse().find((i) => (i.end ? location.pathname === i.to : location.pathname.startsWith(i.to)));

  return (
    <>
      <a className="skip-link" href="#main">{t('app.skip')}</a>
      <aside className="sidebar" aria-label={t('nav.menu')}>
        <Link to="/" className="brand"><span className="brand-mark"><HeartHandshake size={20} /></span>{t('app.name')}</Link>
        <p className="brand-caption">{t('app.tagline')}</p>
        <nav className="nav">
          {items.map(({ to, label, icon: Icon, end, count }) => (
            <NavLink key={to} to={to} end={end}>
              <Icon size={20} aria-hidden="true" />{label}
              {!!count && <span className="badge warning">{count}</span>}
            </NavLink>
          ))}
          {me.role === 'leader' && (
            <NavLink to="/medarbejdere"><UserCog size={20} aria-hidden="true" />{t('nav.staff')}</NavLink>
          )}
        </nav>
        <div className="sidebar-foot">
          <Link to="/konto" className="me">
            <Avatar name={me.name} />
            <span>{me.name}<small>{t(`staff.role_${me.role}`)}</small></span>
          </Link>
          <button className="btn ghost" onClick={logout}><LogOut size={18} aria-hidden="true" />{t('nav.signOut')}</button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <span className="crumb">{t('app.name')} / {current?.label ?? ''}</span>
          <Link to="/" className="brand mobile-brand"><span className="brand-mark"><HeartHandshake size={18} /></span>{t('app.name')}</Link>
          <div className="topbar-actions">
            <LanguageSwitch />
            <Link to="/konto" className="icon-btn" aria-label={t('nav.account')} title={t('nav.account')}><UserRound size={18} /></Link>
            <button className="icon-btn" onClick={logout} aria-label={t('nav.signOut')} title={t('nav.signOut')}><LogOut size={18} /></button>
          </div>
        </header>
        {demoMode && (
          <div className="test-banner" role="note"><TriangleAlert size={16} aria-hidden="true" />{t(IS_DEMO ? 'app.demoBanner' : 'app.testBanner')}</div>
        )}
        <main id="main" className="content">
          <Outlet />
        </main>
      </div>
      <nav className="bottom-nav" aria-label={t('nav.menu')}>
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end}><Icon size={22} aria-hidden="true" /><span>{label.split(' ')[0]}</span></NavLink>
        ))}
      </nav>
    </>
  );
}
