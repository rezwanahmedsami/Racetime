'use client';

import { useState } from 'react';
import { CalendarDays, Clock, Flag, Lock, Monitor, Play, Plus, RotateCcw, Trophy, Unlock, UserCheck, UserX, Users, Timer, Upload } from 'lucide-react';
import { api, errMsg } from '@/lib/api';
import { useStore } from '@/lib/store';
import { fmtClock, fmtElapsed, ResultRow, raceState } from '@/lib/results';
import { Button, Card, cx, Empty, Field, Input, Kbd, Modal, PageHeader, useUI } from '../ui';
import { BigTimer } from '../Timer';
import { EventFormModal } from './EventsPage';

function Stat({ icon, label, value, tone = 'slate', onClick }: { icon: React.ReactNode; label: string; value: number; tone?: string; onClick?: () => void }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-600',
    green: 'bg-emerald-50 text-emerald-600',
    indigo: 'bg-indigo-50 text-indigo-600',
    amber: 'bg-amber-50 text-amber-600',
    red: 'bg-rose-50 text-rose-600',
  };
  return (
    <button onClick={onClick} className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-[0_1px_2px_rgba(16,24,40,.04)] transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md">
      <div className={cx('grid h-11 w-11 place-items-center rounded-xl', tones[tone])}>{icon}</div>
      <div>
        <div className="tnum text-[28px] font-extrabold leading-none text-slate-900">{value}</div>
        <div className="mt-1 text-[13px] font-medium text-slate-500">{label}</div>
      </div>
    </button>
  );
}

function Leaders({ title, rows, pos }: { title: string; rows: ResultRow[]; pos: (r: ResultRow) => number | null }) {
  const medal = ['bg-amber-400', 'bg-slate-300', 'bg-orange-300'];
  return (
    <div>
      <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">{title}</div>
      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-sm text-slate-400">No finishers yet</div>
      ) : (
        <div className="space-y-1.5">
          {rows.slice(0, 3).map((r, i) => (
            <div key={r.record.id} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
              <div className={cx('grid h-7 w-7 place-items-center rounded-full text-xs font-bold text-white', medal[i])}>{pos(r)}</div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-900">{r.name}</div>
                <div className="text-xs text-slate-500">BIB {r.bib}</div>
              </div>
              <div className="tnum text-sm font-bold text-slate-900">{fmtElapsed(r.elapsed)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ControlPage() {
  const { snap, results, refresh, setPage, events } = useStore();
  const { toast, confirm } = useUI();
  const [pendingStart, setPendingStart] = useState<number | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjust, setAdjust] = useState('');
  const [newOpen, setNewOpen] = useState(false);

  if (!snap) {
    return (
      <>
        <Card>
          <Empty
            icon={<Flag />}
            title={events.length ? 'Select a marathon' : 'Welcome to RaceTime'}
            text="Create a marathon, add your runners, then press START when the race begins. Everything is saved on this computer."
            action={
              <Button variant="primary" size="lg" onClick={() => setNewOpen(true)}>
                <Plus size={18} /> Create marathon
              </Button>
            }
          />
        </Card>
        <EventFormModal open={newOpen} onClose={() => setNewOpen(false)} />
      </>
    );
  }

  const ev = snap.event;
  const st = raceState(ev);
  const total = snap.runners.length;
  const finished = results.rows.length;
  const out = snap.runners.filter((r) => r.status === 'DNF' || r.status === 'DNS' || r.status === 'DQ').length;
  const notFinishedActive = results.notFinished.filter((r) => !r.status).length;
  const male = results.rows.filter((r) => r.gender === 'Male');
  const female = results.rows.filter((r) => r.gender === 'Female');

  const doStart = async () => {
    if (pendingStart == null) return;
    try {
      await api.startEvent(ev.id, pendingStart);
      await refresh();
      toast('success', `Race started at ${fmtClock(pendingStart)}`);
    } catch (e) {
      toast('error', errMsg(e));
    }
    setPendingStart(null);
  };

  const doAdjust = async () => {
    // accepts HH:MM:SS(.t) as time of day
    const m = adjust.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d))?)?$/);
    if (!m || !ev.startMs) return toast('error', 'Use time format HH:MM:SS, e.g. 07:00:00');
    const d = new Date(ev.startMs);
    d.setHours(+m[1], +m[2], +(m[3] ?? 0), +(m[4] ?? 0) * 100);
    try {
      await api.setStartTime(ev.id, d.getTime());
      await refresh();
      toast('success', `Start time set to ${fmtClock(d.getTime())}. All finish times recalculated.`);
      setAdjustOpen(false);
    } catch (e) {
      toast('error', errMsg(e));
    }
  };

  const toggleClose = async () => {
    const closing = st === 'running';
    if (closing && !(await confirm({ title: 'Close the race?', text: 'The finish line will stop accepting new times. You can re-open it later if needed.', confirmLabel: 'Close race' }))) return;
    try {
      await api.setEventClosed(ev.id, closing);
      await refresh();
      toast('success', closing ? 'Race closed — results are final' : 'Race re-opened');
    } catch (e) {
      toast('error', errMsg(e));
    }
  };

  const reset = async () => {
    const ok = await confirm({
      title: 'Reset race timing?',
      danger: true,
      typeToConfirm: 'RESET',
      confirmLabel: 'Reset race',
      text: (
        <>
          The start time and all <b>{snap.records.length}</b> finish records will be cleared. Runners stay. A backup is saved first.
        </>
      ),
    });
    if (!ok) return;
    try {
      await api.resetEvent(ev.id);
      await refresh();
      toast('success', 'Race reset. Backup saved.');
    } catch (e) {
      toast('error', errMsg(e));
    }
  };

  return (
    <>
      <PageHeader
        title="Race Control"
        subtitle={
          <span className="flex items-center gap-1.5">
            <CalendarDays size={14} /> {ev.eventDate || 'No date'} · {ev.location || 'No location'} · {ev.distanceKm} km
          </span>
        }
        actions={
          <Button onClick={() => api.openDisplay().catch((e) => toast('error', errMsg(e)))}>
            <Monitor size={16} /> TV display
          </Button>
        }
      />

      {/* Hero: big race clock */}
      <div className="mb-6 overflow-hidden rounded-3xl bg-slate-900 shadow-xl shadow-slate-300/50">
        <div className="relative flex flex-wrap items-center justify-between gap-8 px-10 py-9">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 left-1/3 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl" />
          <div className="relative min-w-0">
            <div className="mb-4 flex items-center gap-3">
              {st === 'running' && (
                <span className="flex items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold uppercase tracking-widest text-emerald-300">
                  <span className="live-dot h-2 w-2 rounded-full bg-emerald-400" /> Race running
                </span>
              )}
              {st === 'ready' && <span className="rounded-full bg-amber-400/15 px-3 py-1 text-xs font-bold uppercase tracking-widest text-amber-300">Ready to start</span>}
              {st === 'closed' && <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold uppercase tracking-widest text-slate-300">Race closed · final time</span>}
            </div>
            <BigTimer startMs={ev.startMs} endMs={ev.endMs} size="xl" />
            <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-400">
              <span className="flex items-center gap-2">
                <Clock size={15} />
                {ev.startMs ? (
                  <>
                    Gun time <b className="tnum text-white">{fmtClock(ev.startMs)}</b>
                  </>
                ) : (
                  'Press START at the exact moment the race begins'
                )}
              </span>
              {st !== 'ready' && (
                <span className="flex items-center gap-2">
                  <UserCheck size={15} /> <b className="tnum text-white">{finished}</b> of {total} finished
                </span>
              )}
            </div>
            {st !== 'ready' && total > 0 && (
              <div className="mt-4 h-2 w-full max-w-xl overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-300 transition-all duration-700" style={{ width: `${Math.min(100, (finished / total) * 100)}%` }} />
              </div>
            )}
          </div>
          <div className="relative flex flex-col items-stretch gap-2.5">
            {st === 'ready' && (
              <button
                onClick={() => setPendingStart(Date.now())}
                className="group relative flex h-44 w-80 flex-col items-center justify-center overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-2xl shadow-emerald-900/40 transition hover:scale-[1.02] hover:from-emerald-300 active:scale-[.97]"
              >
                <span className="absolute inset-0 animate-[pulse-ring_2s_ease-out_infinite] rounded-3xl ring-4 ring-emerald-300/60" />
                <Play size={48} fill="currentColor" className="transition group-hover:scale-110" />
                <span className="mt-2 text-3xl font-black tracking-wide">START RACE</span>
                <span className="text-xs font-semibold text-emerald-50/90">Start time is captured on click</span>
              </button>
            )}
            {st === 'running' && (
              <>
                <button
                  onClick={() => setPage('finish')}
                  className="flex h-20 w-80 items-center justify-center gap-3 rounded-2xl bg-emerald-500 text-xl font-black text-white shadow-lg shadow-emerald-900/40 transition hover:bg-emerald-400 active:scale-[.98]"
                >
                  <Flag size={24} /> Go to Finish Line
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                  <button onClick={() => { setAdjust(fmtClock(ev.startMs, true)); setAdjustOpen(true); }} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold text-white transition hover:bg-white/20">
                    <Timer size={16} /> Adjust start
                  </button>
                  <button onClick={toggleClose} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold text-white transition hover:bg-white/20">
                    <Lock size={16} /> Close race
                  </button>
                </div>
              </>
            )}
            {st === 'closed' && (
              <>
                <button onClick={() => setPage('results')} className="flex h-20 w-80 items-center justify-center gap-3 rounded-2xl bg-indigo-500 text-xl font-black text-white shadow-lg transition hover:bg-indigo-400 active:scale-[.98]">
                  <Trophy size={24} /> View results
                </button>
                <button onClick={toggleClose} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold text-white transition hover:bg-white/20">
                  <Unlock size={16} /> Re-open finish line
                </button>
              </>
            )}
            {st !== 'ready' && (
              <button onClick={reset} className="flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold text-rose-300 transition hover:bg-rose-500/10">
                <RotateCcw size={13} /> Reset race
              </button>
            )}
          </div>
        </div>
        {st === 'ready' && total === 0 && (
          <div className="flex items-center justify-between gap-3 border-t border-white/10 bg-amber-400/10 px-10 py-3 text-sm text-amber-200">
            <span>No runners registered yet. You can still time the race — unknown BIBs are recorded and names appear once added.</span>
            <Button size="sm" onClick={() => setPage('runners')}>
              <Upload size={14} /> Add runners
            </Button>
          </div>
        )}
      </div>

      {/* Stats */}
      <div className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-5">
        <Stat icon={<Users size={20} />} label="Registered" value={total} tone="indigo" onClick={() => setPage('runners')} />
        <Stat icon={<UserCheck size={20} />} label="Finished" value={finished} tone="green" onClick={() => setPage('results')} />
        <Stat icon={<Timer size={20} />} label="On course" value={st === 'ready' ? 0 : notFinishedActive} tone="slate" onClick={() => setPage('runners')} />
        <Stat icon={<UserX size={20} />} label="DNF / DNS / DQ" value={out} tone="red" onClick={() => setPage('runners')} />
        <Stat icon={<Clock size={20} />} label="Times without BIB" value={results.unassigned.length} tone="amber" onClick={() => setPage('finish')} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="p-6 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold">Leaders</h2>
            <Button size="sm" variant="ghost" onClick={() => setPage('results')}>
              Full results →
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-6 2xl:grid-cols-3">
            <Leaders title="Overall" rows={results.rows} pos={(r) => r.pos} />
            <Leaders title="Male" rows={male} pos={(r) => r.genderPos} />
            <Leaders title="Female" rows={female} pos={(r) => r.genderPos} />
          </div>
        </Card>
        <Card className="p-6">
          <h2 className="mb-4 text-base font-bold">Latest finishers</h2>
          {results.rows.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-400">Nobody has finished yet</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {[...results.rows]
                .sort((a, b) => b.record.createdMs - a.record.createdMs)
                .slice(0, 6)
                .map((r) => (
                  <div key={r.record.id} className="flex items-center gap-3 py-2.5">
                    <div className="tnum w-8 text-sm font-bold text-slate-400">#{r.pos}</div>
                    <div className="min-w-0 flex-1">
                      <div className={cx('truncate text-sm font-semibold', r.registered ? 'text-slate-900' : 'text-amber-700')}>{r.name}</div>
                      <div className="text-xs text-slate-500">BIB {r.bib}</div>
                    </div>
                    <div className="tnum text-sm font-bold">{fmtElapsed(r.elapsed)}</div>
                  </div>
                ))}
            </div>
          )}
        </Card>
      </div>

      {/* Confirm start — time already captured at click */}
      <Modal
        open={pendingStart != null}
        onClose={() => setPendingStart(null)}
        title="Confirm race start"
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setPendingStart(null)}>Cancel</Button>
            <Button variant="success" autoFocus onClick={doStart}>
              <Play size={16} /> Yes, race started
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">The start time was captured when you clicked START:</p>
        <div className="tnum my-4 rounded-xl bg-emerald-50 py-4 text-center text-4xl font-black text-emerald-700">{fmtClock(pendingStart)}</div>
        <p className="text-sm text-slate-500">
          Confirm to begin timing from this moment. Press <Kbd>Enter</Kbd> to confirm. You can fine-tune the start time later.
        </p>
      </Modal>

      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title="Adjust start time"
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setAdjustOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={doAdjust}>
              Save start time
            </Button>
          </>
        }
      >
        <p className="mb-4 text-sm text-slate-600">Use this if START was clicked a little early or late. All finish times are recalculated automatically.</p>
        <Field label="Actual start time (time of day)" hint="Format HH:MM:SS.t — e.g. 07:00:00.0">
          <Input autoFocus className="tnum text-lg" value={adjust} onChange={(e) => setAdjust(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doAdjust()} />
        </Field>
      </Modal>
    </>
  );
}
