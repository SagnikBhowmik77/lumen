'use client';
// Site-wide state from GET /api/site: the announcement banner, maintenance mode and which features
// this person has (admins can switch features on for some people first). Refreshed every minute.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api';
import { setBrand } from './brand';
import { useAuth } from './auth';
import { Banner, MaintenanceScreen } from '@/components/SiteBanner';
import { OfflineBar } from '@/components/StateScreen';

const SiteContext = createContext({ site: null, refresh: () => {}, feature: () => true });

export function SiteProvider({ children }) {
  const { user } = useAuth();
  const [site, setSite] = useState(null);
  const refresh = useCallback(() => api('/api/site').then((s) => { setSite(s); setBrand(s.branding); }).catch(() => {}), []);
  const userKey = user === undefined ? undefined : `${user?.id ?? 'out'}:${user?.role ?? ''}`;

  useEffect(() => {
    if (userKey === undefined) return undefined;
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => clearInterval(timer);
  }, [userKey, refresh]);

  // Any request answered "maintenance" shows the notice at once.
  useEffect(() => {
    const on = (e) => setSite((s) => ({ ...(s ?? { features: {} }), maintenance: { on: true, message: e.detail || '' } }));
    window.addEventListener('lumen:maintenance', on);
    return () => window.removeEventListener('lumen:maintenance', on);
  }, []);

  const feature = useCallback((key) => site?.features?.[key] ?? true, [site]);
  const blocked = site?.maintenance?.on && user?.role !== 'admin';
  return (
    <SiteContext.Provider value={{ site, refresh, feature }}>
      {blocked ? <MaintenanceScreen message={site.maintenance.message} onRetry={() => window.location.reload()} /> : (
        <div className="flex h-[100dvh] flex-col">
          {site?.announcement && <Banner announcement={site.announcement} />}
          {site?.maintenance?.on && <div role="status" className="bg-danger px-4 py-1 text-center text-xs font-medium text-white dark:text-stone-950">Maintenance mode is on: only admins can use Lumen right now.</div>}
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          <OfflineBar />
        </div>
      )}
    </SiteContext.Provider>
  );
}

export const useSite = () => useContext(SiteContext);
