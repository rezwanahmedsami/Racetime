'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Maximize2, Minimize2, Pause, Play } from 'lucide-react';
import { api, isTauri, Snapshot } from '@/lib/api';
import { computeResults, fmtElapsed, fmtPace, raceState, ResultRow } from '@/lib/results';
import { cx } from './ui';
import { BigTimer } from './Timer';

type View = 'All' | 'Male' | 'Female';
const VIEWS: View[] = ['All', 'Male', 'Female'];
const LABEL: Record<View, string> = { All: 'Overall', Male: 'Male', Female: 'Female' };

function Clock({ snap }: { snap: Snapshot | null }) {
  const ev = snap?.event;
  return <BigTimer startMs={ev?.startMs ?? null} endMs={ev?.endMs ?? null} size="tv" tone="light" tenths={false} />;
}

/**
 * Big-screen leaderboard for a TV or projector. Opened as a second window from the main app.
 * Reads the same local database every second.
 */
export default function LiveDisplay() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [view, setView] = useState<View>('All');
  const [rotate, setRotate] = useState(true);
  const [full, setFull] = useState(false);
  const [flashId, setFlashId] = useState<number | null>(null);
  const lastMax = useRef<number | null>(null);

  useEffect(() => {
    if (!isTauri()) return;
    let alive = true;
    const load = async () => {
      try {
        const id = await api.getActiveEvent();
        const s = id != null ? await api.snapshot(id) : null;
        if (!alive) return;
        setSnap(s);
        const newest = s?.records.reduce((m, r) => (r.bib && r.id > m ? r.id : m), 0) ?? 0;
        if (lastMax.current != null && newest > lastMax.current) setFlashId(newest);
        lastMax.current = Math.max(newest, lastMax.current ?? 0);
      } catch {}
    };
    load();
    const h = setInterval(load, 1000);
    return () => {
      alive = false;
      clearInterval(h);
    };
  }, []);

  useEffect(() => {
    if (!rotate) return;
    const h = setInterval(() => setView((v) => VIEWS[(VIEWS.indexOf(v) + 1) % VIEWS.length]), 15000);
    return () => clearInterval(h);
  }, [rotate]);

  const toggleFull = async () => {
    try {
      const w = getCurrentWindow();
      const f = !(await w.isFullscreen());
      await w.setFullscreen(f);
      setFull(f);
    } catch {}
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'F11' || e.key === 'f') {
        e.preventDefault();
        toggleFull();
      }
      if (e.key === 'Escape' && full) toggleFull();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const res = useMemo(() => computeResults(snap), [snap]);
  const list = view === 'All' ? res.rows : res.rows.filter((r) => r.gender === view);
  const pos = (r: ResultRow) => (view === 'All' ? r.pos : r.genderPos);
  const latest = [...res.rows].sort((a, b) => b.record.createdMs - a.record.createdMs).slice(0, 8);
  const flash = res.rows.find((r) => r.record.id === flashId);
  const ev = snap?.event;
  const st = raceState(ev);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white" onDoubleClick={toggleFull}>
      {/* Header */}
      <div className="flex items-center justify-between gap-6 border-b border-slate-200 px-10 py-6">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <span className={cx('h-3.5 w-3.5 rounded-full', st === 'running' ? 'live-dot bg-rose-500' : 'bg-slate-300')} />
            <span className="text-sm font-bold uppercase tracking-[0.25em] text-slate-500">{st === 'running' ? 'Live results' : st === 'closed' ? 'Final results' : 'Results'}</span>
          </div>
          <div className="mt-1 truncate text-[min(3.6vw,44px)] font-black tracking-tight text-slate-900">{ev?.name ?? 'RaceTime'}</div>
          {ev && <div className="text-lg text-slate-500">{[ev.location, `${ev.distanceKm} km`].filter(Boolean).join(' · ')}</div>}
        </div>
        <div className="text-right">
          <Clock snap={snap} />
          <div className="mt-1 text-lg font-semibold text-slate-500">
            <span className="tnum font-bold text-emerald-600">{res.rows.length}</span> finished{snap?.runners.length ? ` of ${snap.runners.length}` : ''}
          </div>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_minmax(320px,30%)] gap-8 px-10 py-6">
        {/* Leaderboard */}
        <div className="flex min-h-0 flex-col">
          <div className="mb-4 flex items-center gap-2">
            {VIEWS.map((v) => (
              <button key={v} onClick={() => { setView(v); setRotate(false); }} className={cx('rounded-full px-6 py-2 text-lg font-bold transition', view === v ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200')}>
                {LABEL[v]}
              </button>
            ))}
            <button onClick={() => setRotate(!rotate)} className="ml-2 flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold text-slate-400 hover:bg-slate-100" title="Auto-rotate views every 15 s">
              {rotate ? <Pause size={14} /> : <Play size={14} />} Auto
            </button>
          </div>
          {/* Podium */}
          <div className="mb-5 grid grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => {
              const r = list[i];
              const style = ['from-amber-300 to-amber-400 text-amber-950', 'from-slate-200 to-slate-300 text-slate-800', 'from-orange-200 to-orange-300 text-orange-950'][i];
              return (
                <div key={i} className={cx('rounded-3xl bg-gradient-to-br p-5 shadow-sm', style, r && 'animate-[pop_.3s_ease-out]')}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-black uppercase tracking-widest opacity-70">{['🥇 1st', '🥈 2nd', '🥉 3rd'][i]}</span>
                    {r && <span className="rounded-full bg-white/40 px-2.5 py-0.5 text-sm font-bold">BIB {r.bib}</span>}
                  </div>
                  <div className="mt-2 truncate text-[min(2.3vw,30px)] font-black leading-tight">{r ? r.name : '—'}</div>
                  <div className="tnum mt-1 text-[min(2.6vw,34px)] font-black leading-none">{r ? fmtElapsed(r.elapsed) : '--:--:--'}</div>
                </div>
              );
            })}
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-200">
            <table className="w-full table-fixed">
              <thead className="bg-slate-50 text-left text-sm font-bold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="w-[11%] px-5 py-3">Pos</th>
                  <th className="w-[12%] py-3">BIB</th>
                  <th className="py-3">Runner</th>
                  <th className="w-[24%] py-3">Time</th>
                  <th className="w-[12%] py-3 pr-5">Pace</th>
                </tr>
              </thead>
              <tbody className="text-[min(1.8vw,24px)]">
                {list.slice(3, 15).map((r) => (
                  <tr key={r.record.id} className="border-t border-slate-100">
                    <td className="tnum px-5 py-2.5 font-black text-slate-400">{pos(r)}</td>
                    <td className="py-2.5 font-bold">{r.bib}</td>
                    <td className="truncate py-2.5 pr-4 font-semibold">{r.name}</td>
                    <td className="tnum py-2.5 font-black">{fmtElapsed(r.elapsed)}</td>
                    <td className="tnum py-2.5 pr-5 text-slate-500">{fmtPace(r.elapsed, ev?.distanceKm ?? 0)}</td>
                  </tr>
                ))}
                {list.length <= 3 && (
                  <tr><td colSpan={5} className="py-10 text-center text-slate-400">{list.length ? '' : 'Waiting for finishers…'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Latest finishers */}
        <div className="flex min-h-0 flex-col">
          <div className="mb-4 text-lg font-bold uppercase tracking-wider text-slate-400">Just finished</div>
          {flash && (
            <div key={flash.record.id} className="mb-4 rounded-3xl bg-emerald-500 p-5 text-white animate-[flash_.4s_ease-out]">
              <div className="text-sm font-bold uppercase tracking-widest opacity-80">Finisher #{flash.pos}</div>
              <div className="truncate text-[min(2.6vw,34px)] font-black">{flash.name}</div>
              <div className="flex items-end justify-between">
                <span className="text-lg font-bold opacity-90">BIB {flash.bib}</span>
                <span className="tnum text-[min(2.6vw,34px)] font-black">{fmtElapsed(flash.elapsed)}</span>
              </div>
            </div>
          )}
          <div className="min-h-0 flex-1 space-y-2 overflow-hidden">
            {latest.filter((r) => r.record.id !== flash?.record.id).map((r) => (
              <div key={r.record.id} className="flex items-center gap-4 rounded-2xl bg-slate-50 px-4 py-3">
                <div className="tnum w-12 text-xl font-black text-slate-400">#{r.pos}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xl font-bold">{r.name}</div>
                  <div className="text-sm text-slate-500">BIB {r.bib}</div>
                </div>
                <div className="tnum text-xl font-black">{fmtElapsed(r.elapsed)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <button onClick={toggleFull} className="fixed bottom-4 right-4 rounded-full bg-white/80 p-3 text-slate-400 shadow hover:text-slate-700" title="Full screen (F11)">
        {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
      </button>
    </div>
  );
}
