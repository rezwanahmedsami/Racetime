'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, CornerDownLeft, Flag, Hourglass, Pencil, Timer, Undo2, Volume2, VolumeX, XCircle } from 'lucide-react';
import { api, errMsg, FinishRecord } from '@/lib/api';
import { usePrefs, useStore } from '@/lib/store';
import { bibKey, computeResults, fmtClock, fmtElapsed, fmtPace, raceState } from '@/lib/results';
import { beep, Button, Card, cx, Empty, Kbd, PageHeader, useUI } from '../ui';
import { RecordModal } from '../RecordModal';
import { BigTimer } from '../Timer';

interface Feedback {
  kind: 'ok' | 'warn' | 'error';
  bib: string;
  title: string;
  detail: string;
  time?: string;
  pos?: number;
  at: number;
}

export default function FinishPage() {
  const { snap, results, refresh, setPage } = useStore();
  const { toast } = useUI();
  const [prefs, setPrefs] = usePrefs();
  const [bib, setBib] = useState('');
  const [fb, setFb] = useState<Feedback | null>(null);
  const [editRec, setEditRec] = useState<FinishRecord | null>(null);
  const [target, setTarget] = useState<number | null>(null); // selected queued time
  const inputRef = useRef<HTMLInputElement>(null);
  const firstKeyTs = useRef<number | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());

  const ev = snap?.event;
  const st = raceState(ev);
  const evId = ev?.id;

  const focus = () => {
    setTimeout(() => inputRef.current?.focus(), 0);
  };
  useEffect(() => focus(), []);

  const say = useCallback(
    (f: Omit<Feedback, 'at'>) => {
      setFb({ ...f, at: Date.now() });
      if (prefs.sound) beep(f.kind === 'ok' ? 'ok' : f.kind === 'warn' ? 'warn' : 'error');
    },
    [prefs.sound],
  );

  /** Processes one entry. Entries are chained so fast typing never races. */
  const process = useCallback(
    async (rawBib: string, ts: number, preferTarget: number | null) => {
      if (!evId) return;
      const b = rawBib.trim();
      try {
        const fresh = await api.snapshot(evId);
        const res = computeResults(fresh);
        const dup = res.rows.find((r) => bibKey(r.bib) === bibKey(b)) ?? res.disqualified.find((r) => bibKey(r.bib) === bibKey(b));
        if (dup) {
          say({ kind: 'error', bib: b, title: `BIB ${b} already finished`, detail: `${dup.name} — recorded at ${fmtElapsed(dup.elapsed)} (position ${dup.pos || '—'}). Not saved again.` });
          return;
        }
        let rec: FinishRecord;
        const queue = res.unassigned;
        if (prefs.assignQueue && queue.length) {
          const q = queue.find((x) => x.id === preferTarget) ?? queue[0];
          rec = await api.updateRecord(q.id, b, q.tsMs);
        } else {
          rec = await api.addRecord(evId, b, ts, 'bib');
        }
        const after = computeResults(await api.snapshot(evId));
        const row = after.rows.find((r) => r.record.id === rec.id);
        const runner = res.byBib.get(bibKey(b));
        const time = fmtElapsed(rec.tsMs - (fresh.event.startMs ?? 0));
        if (runner) {
          say({ kind: 'ok', bib: runner.bib, title: runner.name, detail: [runner.gender, runner.category, row?.genderPos ? `${runner.gender} #${row.genderPos}` : ''].filter(Boolean).join(' · '), time, pos: row?.pos });
        } else {
          say({ kind: 'warn', bib: b, title: 'Unregistered BIB', detail: 'Time saved. The name will appear automatically if this BIB is added to the runner list.', time, pos: row?.pos });
        }
      } catch (e) {
        const m = errMsg(e);
        say({
          kind: 'error',
          bib: b,
          title: m === 'DUPLICATE' ? `BIB ${b} already finished` : m === 'NOT_STARTED' ? 'Race has not started' : 'Could not save',
          detail: m === 'NOT_STARTED' ? 'Press START on Race Control first.' : m === 'DUPLICATE' ? 'This BIB already has a finish time.' : m,
        });
      } finally {
        await refresh();
      }
    },
    [evId, prefs.assignQueue, refresh, say],
  );

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const now = Date.now();
    const b = bib.trim();
    if (!b) return;
    const ts = prefs.captureOn === 'first-key' && firstKeyTs.current ? firstKeyTs.current : now;
    firstKeyTs.current = null;
    setBib('');
    const t = target;
    setTarget(null);
    if (st !== 'running') {
      say({ kind: 'error', bib: b, title: st === 'closed' ? 'Race is closed' : 'Race has not started', detail: st === 'closed' ? 'Re-open the finish line from Race Control to add times.' : 'Press START on Race Control first.' });
      return;
    }
    chain.current = chain.current.then(() => process(b, ts, t));
    focus();
  };

  const markTime = useCallback(() => {
    const ts = Date.now();
    if (!evId || st !== 'running') return;
    chain.current = chain.current.then(async () => {
      try {
        await api.addRecord(evId, null, ts, 'mark');
        if (prefs.sound) beep('ok');
      } catch (e) {
        toast('error', errMsg(e));
      }
      await refresh();
    });
    focus();
  }, [evId, st, prefs.sound, refresh, toast]);

  const undoLast = useCallback(async () => {
    const last = [...(snap?.records ?? [])].sort((a, b) => b.createdMs - a.createdMs)[0];
    if (!last) return;
    try {
      await api.deleteRecord(last.id);
      await refresh();
      toast('info', `Removed ${last.bib ? 'BIB ' + last.bib : 'time without BIB'} (${fmtElapsed(last.tsMs - (ev?.startMs ?? 0))})`, {
        label: 'Restore',
        run: () => api.restoreRecord(last.id).then(refresh).catch((e) => toast('error', errMsg(e))),
      });
    } catch (e) {
      toast('error', errMsg(e));
    }
    focus();
  }, [snap, ev, refresh, toast]);

  // Global keys on this page: F2 = mark time, Ctrl+Z (empty input) = undo, Esc = clear
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (editRec) return;
      if (e.key === 'F2') {
        e.preventDefault();
        markTime();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !bib) {
        e.preventDefault();
        undoLast();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [markTime, undoLast, bib, editRec]);

  if (!snap || !ev) {
    return <Card><Empty icon={<Flag />} title="No marathon selected" text="Create or open a marathon first." action={<Button variant="primary" onClick={() => setPage('events')}>Go to Marathons</Button>} /></Card>;
  }

  const preview = bib.trim() ? results.byBib.get(bibKey(bib)) : undefined;
  const already = bib.trim() ? results.finishedBibs.has(bibKey(bib)) : false;
  const recent = [...snap.records].sort((a, b) => b.createdMs - a.createdMs).slice(0, 15);
  const rowById = new Map(results.rows.map((r) => [r.record.id, r]));
  const queue = results.unassigned;
  const lastRec = [...results.rows].sort((a, b) => b.record.createdMs - a.record.createdMs)[0];
  const fresh = (ms: number) => Date.now() - ms < 4000;
  const assigning = prefs.assignQueue && queue.length > 0;
  const tgt = assigning ? (queue.find((q) => q.id === target) ?? queue[0]) : null;

  return (
    <>
      <PageHeader
        title="Finish Line"
        subtitle="Type the BIB number the caller announces and press Enter. The finish time is saved instantly."
        actions={
          <>
            <Button variant="ghost" onClick={() => setPrefs({ sound: !prefs.sound })} title="Sound">
              {prefs.sound ? <Volume2 size={16} /> : <VolumeX size={16} />} Sound {prefs.sound ? 'on' : 'off'}
            </Button>
            <Button onClick={undoLast} disabled={!snap.records.length}>
              <Undo2 size={16} /> Undo last <Kbd>Ctrl Z</Kbd>
            </Button>
          </>
        }
      />

      {st !== 'running' && (
        <div className={cx('mb-5 flex items-center justify-between rounded-2xl border px-5 py-4', st === 'ready' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-100 text-slate-700')}>
          <div className="flex items-center gap-3 text-sm font-medium">
            <AlertTriangle size={18} />
            {st === 'ready' ? 'The race has not started. Press START on Race Control when the race begins.' : 'This race is closed. Re-open it on Race Control to add more finish times.'}
          </div>
          <Button size="sm" variant="dark" onClick={() => setPage('control')}>
            Race Control
          </Button>
        </div>
      )}

      {/* Giant race clock band */}
      <div className="relative mb-6 overflow-hidden rounded-3xl bg-slate-900 px-10 py-8 shadow-xl shadow-slate-300/50">
        <div className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full bg-indigo-500/25 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-slate-400">
              {st === 'running' && <span className="live-dot h-2 w-2 rounded-full bg-emerald-400" />} Race time
            </div>
            <BigTimer startMs={ev.startMs} endMs={ev.endMs} size="xl" />
          </div>
          <div className="flex items-end gap-8">
            {lastRec && (
              <div className="hidden text-right 2xl:block">
                <div className="text-xs font-bold uppercase tracking-widest text-slate-500">Last finisher</div>
                <div className="max-w-[260px] truncate text-xl font-bold text-white">{lastRec.name}</div>
                <div className="tnum text-sm text-slate-400">
                  #{lastRec.pos} · BIB {lastRec.bib} · {fmtElapsed(lastRec.elapsed)}
                </div>
              </div>
            )}
            <div className="text-right">
              <div className="tnum text-6xl font-black leading-none text-emerald-400">{results.rows.length}</div>
              <div className="mt-1 text-sm font-semibold text-slate-400">finished of {snap.runners.length}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card className="p-7">
            <form onSubmit={submit}>
              <div className="relative">
                <input
                  ref={inputRef}
                  value={bib}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!bib && v && !firstKeyTs.current) firstKeyTs.current = Date.now();
                    if (!v) firstKeyTs.current = null;
                    setBib(v);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setBib('');
                      firstKeyTs.current = null;
                    }
                  }}
                  onBlur={() => {
                    // keep the cursor in the BIB box unless the user clicked another input
                    setTimeout(() => {
                      const a = document.activeElement;
                      if (!editRec && (!a || a === document.body)) inputRef.current?.focus();
                    }, 50);
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="BIB number"
                  className={cx(
                    'tnum h-28 w-full rounded-2xl border-2 bg-slate-50 pl-8 pr-48 text-[56px] font-black tracking-[0.08em] text-slate-900 outline-none transition placeholder:text-[40px] placeholder:font-bold placeholder:tracking-normal placeholder:text-slate-300',
                    already ? 'border-rose-400 bg-rose-50 focus:ring-8 focus:ring-rose-100' : 'border-slate-200 focus:border-indigo-500 focus:bg-white focus:ring-8 focus:ring-indigo-100',
                  )}
                />
                <button type="submit" disabled={!bib.trim()} className="absolute right-3 top-3 flex h-22 items-center gap-2 rounded-xl bg-indigo-600 px-7 text-xl font-bold text-white shadow-lg shadow-indigo-200 transition hover:bg-indigo-700 disabled:opacity-40">
                  SAVE <CornerDownLeft size={22} />
                </button>
              </div>
              <div className="mt-3 flex h-6 items-center gap-2 text-sm">
                {bib.trim() ? (
                  already ? (
                    <span className="font-semibold text-rose-600">✕ BIB {bib.trim()} has already finished</span>
                  ) : preview ? (
                    <span className="font-semibold text-emerald-700">✓ {preview.name} · {preview.gender}{preview.category ? ` · ${preview.category}` : ''}</span>
                  ) : (
                    <span className="font-medium text-amber-700">BIB not in runner list — the time will still be saved</span>
                  )
                ) : assigning && tgt ? (
                  <span className="font-medium text-amber-700">
                    Next BIB will be assigned to the queued time <b className="tnum">{fmtElapsed(tgt.tsMs - (ev.startMs ?? 0))}</b>
                  </span>
                ) : (
                  <span className="text-slate-400">
                    <Kbd>Enter</Kbd> save · <Kbd>Esc</Kbd> clear · <Kbd>F2</Kbd> mark time without BIB (group arrivals)
                  </span>
                )}
              </div>
            </form>
          </Card>

          {/* Feedback */}
          {fb && (
            <div
              key={fb.at}
              className={cx(
                'flex items-center gap-5 rounded-2xl border-2 p-6 animate-[flash_.25s_ease-out]',
                fb.kind === 'ok' && 'border-emerald-300 bg-emerald-50',
                fb.kind === 'warn' && 'border-amber-300 bg-amber-50',
                fb.kind === 'error' && 'border-rose-300 bg-rose-50',
              )}
            >
              <div className={cx('grid h-16 w-16 shrink-0 place-items-center rounded-2xl text-white', fb.kind === 'ok' && 'bg-emerald-500', fb.kind === 'warn' && 'bg-amber-500', fb.kind === 'error' && 'bg-rose-500')}>
                {fb.kind === 'ok' ? <CheckCircle2 size={34} /> : fb.kind === 'warn' ? <AlertTriangle size={32} /> : <XCircle size={34} />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-500">BIB {fb.bib}</div>
                <div className="truncate text-3xl font-extrabold text-slate-900">{fb.title}</div>
                <div className="mt-0.5 text-sm text-slate-600">{fb.detail}</div>
              </div>
              {fb.time && (
                <div className="text-right">
                  {fb.pos ? <div className="text-sm font-bold text-slate-500">Position #{fb.pos}</div> : null}
                  <div className="tnum text-4xl font-black text-slate-900">{fb.time}</div>
                </div>
              )}
            </div>
          )}

          {/* Recent */}
          <Card>
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h2 className="text-base font-bold">Recent entries</h2>
              <span className="text-xs text-slate-400">Click a row to correct it</span>
            </div>
            {recent.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">No entries yet</div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-400">
                    <th className="px-6 py-2.5 font-semibold">Pos</th>
                    <th className="py-2.5 font-semibold">BIB</th>
                    <th className="py-2.5 font-semibold">Runner</th>
                    <th className="py-2.5 font-semibold">Finish time</th>
                    <th className="py-2.5 font-semibold">Pace</th>
                    <th className="py-2.5 font-semibold">Recorded at</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => {
                    const row = rowById.get(r.id);
                    const el = r.tsMs - (ev.startMs ?? 0);
                    return (
                      <tr key={r.id} onClick={() => setEditRec(r)} className={cx('cursor-pointer border-t border-slate-100 hover:bg-slate-50', fresh(r.createdMs) && 'row-new')}>
                        <td className="tnum px-6 py-2.5 font-bold text-slate-500">{row?.pos ?? '—'}</td>
                        <td className="py-2.5 font-bold">{r.bib ?? <span className="text-amber-600">no BIB</span>}</td>
                        <td className={cx('py-2.5', row && !row.registered && 'text-amber-700')}>{r.bib ? (row?.name ?? results.byBib.get(bibKey(r.bib))?.name ?? '—') : <span className="text-slate-400">Waiting for BIB…</span>}</td>
                        <td className="tnum py-2.5 font-bold">{fmtElapsed(el)}</td>
                        <td className="tnum py-2.5 text-slate-500">{fmtPace(el, ev.distanceKm)}</td>
                        <td className="tnum py-2.5 text-slate-500">{fmtClock(r.tsMs)}</td>
                        <td className="pr-5 text-right text-slate-300">
                          <Pencil size={14} className="inline" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        {/* Right column */}
        <div className="space-y-6">
          <Card className="p-5">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold">
                <Hourglass size={17} className="text-amber-500" /> Times without BIB
              </h2>
              <span className="rounded-full bg-amber-100 px-2 text-xs font-bold text-amber-800">{queue.length}</span>
            </div>
            <p className="mb-4 text-[13px] leading-relaxed text-slate-500">
              When many runners arrive together, press <Kbd>F2</Kbd> as each one crosses the line. Then type their BIBs in order — each BIB fills the oldest waiting time.
            </p>
            <Button variant="dark" className="mb-3 h-14 w-full text-base" disabled={st !== 'running'} onClick={markTime}>
              <Timer size={18} /> Mark time now <Kbd>F2</Kbd>
            </Button>
            {queue.length > 0 && (
              <div className="max-h-72 space-y-1.5 overflow-y-auto">
                {queue.map((q, i) => {
                  const sel = tgt?.id === q.id;
                  return (
                    <div
                      key={q.id}
                      onClick={() => { setTarget(q.id); focus(); }}
                      className={cx('flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2', sel ? 'border-amber-400 bg-amber-50' : 'border-slate-200 hover:bg-slate-50')}
                    >
                      <span className="w-5 text-xs font-bold text-slate-400">{i + 1}</span>
                      <span className="tnum flex-1 font-bold">{fmtElapsed(q.tsMs - (ev.startMs ?? 0))}</span>
                      {sel && <span className="text-[11px] font-semibold text-amber-700">next BIB →</span>}
                      <button onClick={(e) => { e.stopPropagation(); setEditRec(q); }} className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700">
                        <Pencil size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            <label className="mt-4 flex items-center gap-2 text-[13px] text-slate-600">
              <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={prefs.assignQueue} onChange={(e) => setPrefs({ assignQueue: e.target.checked })} />
              Typed BIBs fill waiting times first
            </label>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-base font-bold">Time capture</h2>
            <div className="space-y-2">
              {([
                ['enter', 'When Enter is pressed', 'Simple and predictable (default).'],
                ['first-key', 'When typing starts', 'More accurate: the time is taken at the first digit, before the full BIB is typed.'],
              ] as const).map(([v, t, d]) => (
                <label key={v} className={cx('flex cursor-pointer gap-3 rounded-xl border p-3', prefs.captureOn === v ? 'border-indigo-400 bg-indigo-50/60' : 'border-slate-200 hover:bg-slate-50')}>
                  <input type="radio" name="cap" className="mt-1 accent-indigo-600" checked={prefs.captureOn === v} onChange={() => setPrefs({ captureOn: v })} />
                  <div>
                    <div className="text-sm font-semibold">{t}</div>
                    <div className="text-xs text-slate-500">{d}</div>
                  </div>
                </label>
              ))}
            </div>
          </Card>
        </div>
      </div>
      <RecordModal record={editRec} onClose={() => { setEditRec(null); focus(); }} />
    </>
  );
}
