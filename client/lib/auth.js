'use client';
// Who is signed in, for the whole app.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
// Phase P: the live connection library loads with the chat screen, not on every page.
const closeSocket = () => import('./socket').then((m) => m.closeSocket()).catch(() => {});
import { applyAppearance } from './appearance';
import { setFormatPrefs } from './format';
import { startJourney, stopJourney } from './journey';
import { installErrorReporting } from './errorReport';
import { applyLowData } from './lowData';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // undefined = still checking, null = signed out.
  const [user, setUser] = useState(undefined);
  // Phase M: the account's look (accent, festival theme, text size, accessibility) wherever it is used.
  useEffect(() => { if (user?.settings) applyAppearance(user.settings); }, [user?.settings]);
  // Phase Z1: number, date and clock formats for every toLocale…() call.
  if (user?.settings?.locale) setFormatPrefs(user.settings.locale); // before children render (idempotent)
  // Phase O: the UI step log (pages + button labels only), unless switched off in Settings.
  // Phase P: browser errors go to the error log; <html lang> follows the app language.
  useEffect(() => { installErrorReporting(); }, []);
  useEffect(() => { document.documentElement.lang = user?.settings?.uiLanguage ?? 'en'; }, [user?.settings?.uiLanguage]);
  // Phase T: low-data mode follows the setting (and, on "auto", the phone's connection).
  useEffect(() => { applyLowData(user?.settings?.lowData ?? 'auto'); }, [user?.settings?.lowData]);
  const logJourney = Boolean(user) && user.settings?.journeyLog !== false;
  useEffect(() => { if (logJourney) startJourney(); else stopJourney(); }, [logJourney]);
  const [notice, setNotice] = useState('');
  // Phase Z3: consent, email confirmation; a one-time message after sign-in.
  const [account, setAccount] = useState(null);
  const [flash, setFlash] = useState('');
  useEffect(() => {
    if (!user?.id) { setAccount(null); return; }
    api('/api/me').then((r) => setAccount(r.account ?? null)).catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    if (!getToken()) { setUser(null); return undefined; }
    // Only a refused login signs out (api() handles 401 / disabled). Seen 2026-11-26: any failure
    // here (no network, a request cut off by leaving the page, the API waking up on Render's free
    // plan) used to delete the login. Now it waits and tries again.
    let stop = false;
    (async () => {
      for (let attempt = 0; !stop; attempt++) {
        try {
          const r = await api('/api/me');
          if (!stop) setUser(r.user);
          return;
        } catch (err) {
          // Maintenance is not a sign-out: keep the login; the maintenance page shows until it ends.
          if (err.code === 'maintenance' || stop) return;
          if (err.status === 401 || err.code === 'account_disabled') { setToken(null); setUser(null); return; }
          await new Promise((resolve) => { setTimeout(resolve, Math.min(30_000, 2000 * 2 ** attempt)); });
        }
      }
    })();
    return () => { stop = true; };
  }, []);

  useEffect(() => {
    const onSignedOut = (e) => { setToken(null); closeSocket(); setUser(null); setNotice(e.detail || ''); };
    window.addEventListener('lumen:signed-out', onSignedOut);
    return () => window.removeEventListener('lumen:signed-out', onSignedOut);
  }, []);

  const signIn = useCallback(async (path, body) => {
    const r = await api(path, { method: 'POST', body });
    // Phase L: two-factor accounts first get a ticket for the code step.
    if (r.twoFactorRequired) return { twoFactorRequired: true, ticket: r.ticket };
    setToken(r.token);
    setNotice('');
    if (r.deletionCancelled) setFlash('Welcome back. Your account will not be deleted.');
    setUser(r.user);
    return r.user;
  }, []);

  // Phase L: a token from Google / GitHub sign-in (the /oauth page).
  const acceptToken = useCallback(async (token) => {
    setToken(token);
    const r = await api('/api/me');
    setNotice('');
    setUser(r.user);
  }, []);

  const signOut = useCallback(async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* already signed out */ }
    setToken(null);
    closeSocket();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, setUser, notice, account, setAccount, flash, setFlash, login: (b) => signIn('/api/auth/login', b), register: (b) => signIn('/api/auth/register', b), signOut,
      twoFactor: (ticket, code) => signIn('/api/auth/2fa', { ticket, code }), passkey: (b) => signIn('/api/auth/passkey', b), acceptToken }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
