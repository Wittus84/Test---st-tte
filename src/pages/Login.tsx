import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HeartHandshake } from 'lucide-react';
import { useAuth } from '../auth';
import { ErrorText } from '../components/ui';
import { LanguageSwitch } from '../components/Layout';

export function Login() {
  const { t } = useTranslation();
  const { login, showDemoLogins, signedOut } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(err);
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="auth-side">
        <div className="brand"><span className="brand-mark"><HeartHandshake size={20} /></span>{t('app.name')}</div>
        <p className="auth-quote">{t('auth.quote')}</p>
        <p className="muted">{t('app.tagline')}</p>
      </div>
      <main className="auth-main">
        <form className="auth-form" onSubmit={submit}>
          <div className="spread"><span className="eyebrow">{t('app.name')}</span><LanguageSwitch /></div>
          <h1>{t('auth.title')}</h1>
          <p className="muted">{t('auth.subtitle')}</p>
          {signedOut && <div className="notice">{t('auth.signedOut')}</div>}
          <ErrorText error={error} />
          <div className="field">
            <label htmlFor="email">{t('auth.email')}</label>
            <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password">{t('auth.password')}</label>
            <input id="password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button className="btn" type="submit" disabled={busy}>{t('auth.submit')}</button>
          {showDemoLogins && <p className="small muted">{t('auth.demoHint')}</p>}
        </form>
      </main>
    </div>
  );
}
