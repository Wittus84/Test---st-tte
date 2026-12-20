import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, post, type User } from './api';

interface AuthState {
  user: User | null;
  ready: boolean;
  demoMode: boolean;
  showDemoLogins: boolean;
  signedOut: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [showDemoLogins, setShowDemoLogins] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    api<{ demoMode: boolean; showDemoLogins: boolean }>('/config').then((c) => { setDemoMode(c.demoMode); setShowDemoLogins(c.showDemoLogins); }).catch(() => {});
    api<{ user: User | null }>('/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setReady(true));
    // Any 401 during use (idle timeout, deactivated account) returns to the login page.
    const onSignedOut = () => { setUser(null); setSignedOut(true); qc.clear(); };
    window.addEventListener('ss:signed-out', onSignedOut);
    return () => window.removeEventListener('ss:signed-out', onSignedOut);
  }, [qc]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await post<{ user: User }>('/auth/login', { email, password });
    qc.clear();
    setSignedOut(false);
    setUser(r.user);
  }, [qc]);

  const logout = useCallback(async () => {
    await post('/auth/logout', {}).catch(() => {});
    qc.clear();
    setUser(null);
  }, [qc]);

  return <Ctx.Provider value={{ user, ready, demoMode, showDemoLogins, signedOut, login, logout }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

/** The signed-in user; only used inside the signed-in part of the app. */
export function useMe(): User {
  const { user } = useAuth();
  if (!user) throw new Error('not signed in');
  return user;
}
