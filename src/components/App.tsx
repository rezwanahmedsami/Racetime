'use client';

import { useEffect } from 'react';
import { CalendarDays, Database, Flag, Gauge, ListOrdered, Loader2, Monitor, Settings, TriangleAlert, Users } from 'lucide-react';
import { Page, StoreProvider, useNow, useStore } from '@/lib/store';
import { api, errMsg, isTauri } from '@/lib/api';
import { fmtElapsed, raceState } from '@/lib/results';
import { Button, cx, Kbd, Select, UIProvider, useUI } from './ui';
import ControlPage from './pages/ControlPage';
import FinishPage from './pages/FinishPage';
import RunnersPage from './pages/RunnersPage';
import ResultsPage from './pages/ResultsPage';
import EventsPage from './pages/EventsPage';
import SettingsPage from './pages/SettingsPage';

const MOD = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl';

const NAV: { id: Page; label: string; icon: React.ElementType; key: string }[] = [
  { id: 'control', label: 'Race Control', icon: Gauge, key: '1' },
  { id: 'finish', label: 'Finish Line', icon: Flag, key: '2' },
  { id: 'runners', label: 'Runners', icon: Users, key: '3' },
  { id: 'results', label: 'Results', icon: ListOrdered, key: '4' },
  { id: 'events', label: 'Marathons', icon: CalendarDays, key: '5' },
  { id: 'settings', label: 'Settings & Data', icon: Settings, key: '6' },
];

export default function App() {
  return (
    <UIProvider>
      <StoreProvider>
        <Shell />
      </StoreProvider>
    </UIProvider>
  );
}

function RaceClock() {
  const { snap } = useStore();
  const now = useNow(100);
  const ev = snap?.event;
  const st = raceState(ev);
  const el = st === 'running' ? now - (ev!.startMs ?? now) : st === 'closed' ? ev!.endMs! - ev!.startMs! : 0;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2 shadow-sm">
      <span
        className={cx(
          'h-2.5 w-2.5 rounded-full',
          st === 'running' && 'live-dot bg-emerald-500',
          st === 'ready' && 'bg-amber-400',
          st === 'closed' && 'bg-slate-400',
          st === 'none' && 'bg-slate-300',
        )}
      />
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        {st === 'running' ? 'Live' : st === 'closed' ? 'Closed' : st === 'ready' ? 'Not started' : 'No race'}
      </div>
      <div className="tnum text-[26px] font-black leading-none text-slate-900">{fmtElapsed(el, false)}</div>
    </div>
  );
}

function Shell() {
  const { ready, fatal, page, setPage, snap, events, activeId, selectEvent, info, results } = useStore();
  const { toast } = useUI();

  // Ctrl/Cmd + 1..6 navigation
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const n = NAV.find((x) => x.key === e.key);
      if (n) {
        e.preventDefault();
        setPage(n.id);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [setPage]);

  if (!isTauri()) {
    return (
      <div className="grid h-screen place-items-center p-8 text-center text-slate-600">
        <div>
          <div className="text-lg font-semibold text-slate-900">RaceTime runs as a desktop app</div>
          <p className="mt-1 text-sm">Start it with <code className="rounded bg-slate-100 px-1.5">npm run app:dev</code>.</p>
        </div>
      </div>
    );
  }
  if (!ready) {
    return (
      <div className="grid h-screen place-items-center text-slate-500">
        <Loader2 className="animate-spin" />
      </div>
    );
  }

  const PageEl = { control: ControlPage, finish: FinishPage, runners: RunnersPage, results: ResultsPage, events: EventsPage, settings: SettingsPage }[page];

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Sidebar */}
      <aside className="flex w-[244px] shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex items-center gap-3 px-5 pb-4 pt-5">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 text-white shadow-md shadow-indigo-200">
            <Flag size={20} strokeWidth={2.5} />
          </div>
          <div>
            <div className="text-[17px] font-extrabold leading-tight tracking-tight">RaceTime</div>
            <div className="text-[11px] font-medium text-slate-500">Marathon timing</div>
          </div>
        </div>

        <div className="px-3 pb-3">
          <div className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Current marathon</div>
          {events.length ? (
            <Select
              className="bg-slate-50 font-semibold"
              value={activeId ?? ''}
              onChange={(e) => selectEvent(Number(e.target.value)).catch((er) => toast('error', errMsg(er)))}
            >
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
          ) : (
            <button onClick={() => setPage('events')} className="w-full rounded-lg border border-dashed border-slate-300 px-3 py-2 text-left text-sm text-slate-500 hover:border-indigo-400 hover:text-indigo-600">
              + Create a marathon
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-0.5 px-3">
          {NAV.map((n) => {
            const Icon = n.icon;
            const active = page === n.id;
            const badge = n.id === 'finish' && results.unassigned.length > 0 ? results.unassigned.length : null;
            return (
              <button
                key={n.id}
                onClick={() => setPage(n.id)}
                className={cx(
                  'group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition',
                  active ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                )}
              >
                <Icon size={18} className={active ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-600'} />
                <span className="flex-1 text-left">{n.label}</span>
                {badge && <span className="rounded-full bg-amber-500 px-1.5 text-[11px] font-bold text-white">{badge}</span>}
                <span className="hidden text-[10px] font-medium text-slate-400 group-hover:inline">{MOD} {n.key}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-slate-100 p-3">
          <Button variant="secondary" className="w-full" onClick={() => api.openDisplay().catch((e) => toast('error', errMsg(e)))}>
            <Monitor size={16} /> Open TV display
          </Button>
          <button onClick={() => setPage('settings')} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] text-slate-400 hover:bg-slate-50">
            <Database size={13} className="shrink-0" />
            <span className="truncate" title={info?.dataDir}>
              Saved locally · v{info?.version}
            </span>
          </button>
          <div className="px-2 text-[11px] text-slate-400">
            Developed by <b className="font-semibold text-slate-600">Rezwan Ahmed Sami</b>
          </div>
        </div>
      </aside>

      {/* Main */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/80 px-8 backdrop-blur">
          <div className="min-w-0">
            <div className="truncate text-[15px] font-bold text-slate-900">{snap?.event.name ?? 'No marathon selected'}</div>
            {snap && (
              <div className="truncate text-xs text-slate-500">
                {[snap.event.eventDate, snap.event.location, `${snap.event.distanceKm} km`].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
          <div className="flex items-center gap-3">
            {page !== 'finish' && raceState(snap?.event) === 'running' && (
              <Button variant="success" onClick={() => setPage('finish')}>
                <Flag size={16} /> Finish Line <Kbd>{MOD} 2</Kbd>
              </Button>
            )}
            <RaceClock />
          </div>
        </header>
        {(fatal || info?.storageError) && (
          <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-8 py-2 text-sm text-amber-900">
            <TriangleAlert size={16} /> {fatal ?? info?.storageError}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1400px] px-8 py-7">
            <PageEl />
          </div>
        </div>
      </main>
    </div>
  );
}
