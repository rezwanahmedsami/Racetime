'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, AppInfo, errMsg, RaceEvent, Snapshot } from './api';
import { computeResults, Results } from './results';

export type Page = 'control' | 'finish' | 'runners' | 'results' | 'events' | 'settings';

interface Store {
  ready: boolean;
  fatal: string | null;
  info: AppInfo | null;
  events: RaceEvent[];
  activeId: number | null;
  snap: Snapshot | null;
  results: Results;
  page: Page;
  setPage: (p: Page) => void;
  refresh: () => Promise<void>;
  refreshInfo: () => Promise<void>;
  selectEvent: (id: number) => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [events, setEvents] = useState<RaceEvent[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [page, setPage] = useState<Page>('control');
  const seq = useRef(0);

  const refreshInfo = useCallback(async () => {
    setInfo(await api.appInfo());
  }, []);

  const refresh = useCallback(async () => {
    const my = ++seq.current;
    try {
      const evs = await api.listEvents();
      let id = await api.getActiveEvent();
      if (id == null && evs.length) {
        id = evs[0].id;
        await api.setActiveEvent(id);
      }
      const s = id != null ? await api.snapshot(id) : null;
      if (my !== seq.current) return; // a newer refresh superseded this one
      setEvents(evs);
      setActiveId(id);
      setSnap(s);
      setFatal(null);
    } catch (e) {
      setFatal(errMsg(e));
    } finally {
      setReady(true);
    }
  }, []);

  const selectEvent = useCallback(
    async (id: number) => {
      await api.setActiveEvent(id);
      await refresh();
    },
    [refresh],
  );

  useEffect(() => {
    refreshInfo().catch((e) => setFatal(errMsg(e)));
    refresh();
  }, [refresh, refreshInfo]);

  const results = useMemo(() => computeResults(snap), [snap]);

  const value: Store = { ready, fatal, info, events, activeId, snap, results, page, setPage, refresh, refreshInfo, selectEvent };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Re-renders every `ms` milliseconds and returns Date.now(). Keep it in small leaf components. */
export function useNow(ms = 100) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const h = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(h);
  }, [ms]);
  return now;
}

/** Small persistent UI preferences (stored in the webview, not the race database). */
export interface Prefs {
  captureOn: 'enter' | 'first-key';
  sound: boolean;
  assignQueue: boolean;
}
const PREF_KEY = 'racetime.prefs';
const defaultPrefs: Prefs = { captureOn: 'enter', sound: true, assignQueue: true };

export function usePrefs(): [Prefs, (p: Partial<Prefs>) => void] {
  const [prefs, set] = useState<Prefs>(defaultPrefs);
  useEffect(() => {
    try {
      const v = localStorage.getItem(PREF_KEY);
      if (v) set({ ...defaultPrefs, ...JSON.parse(v) });
    } catch {}
  }, []);
  const update = useCallback((p: Partial<Prefs>) => {
    set((cur) => {
      const next = { ...cur, ...p };
      try {
        localStorage.setItem(PREF_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  return [prefs, update];
}
