import type { FinishRecord, RaceEvent, Runner, Snapshot } from './api';

const p2 = (n: number) => String(n).padStart(2, '0');

/** hh:mm:ss or hh:mm:ss.t (tenths, truncated — standard for manual timing). */
export function fmtElapsed(ms: number | null | undefined, tenths = true): string {
  if (ms == null || !isFinite(ms)) return '—';
  const t = Math.max(0, ms);
  const s = Math.floor(t / 1000);
  const out = `${p2(Math.floor(s / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`;
  return tenths ? `${out}.${Math.floor((t % 1000) / 100)}` : out;
}

/** Wall-clock time of day, e.g. 07:42:13.4 */
export function fmtClock(ts: number | null | undefined, tenths = true): string {
  if (ts == null) return '—';
  const d = new Date(ts);
  const out = `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  return tenths ? `${out}.${Math.floor(d.getMilliseconds() / 100)}` : out;
}

export function fmtDateTime(ts: number | null | undefined): string {
  if (ts == null || !ts) return '—';
  return new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
}

export function fmtPace(ms: number, km: number): string {
  if (!km || km <= 0) return '—';
  const sec = ms / 1000 / km;
  return `${Math.floor(sec / 60)}:${p2(Math.floor(sec % 60))}`;
}

/** Parses "1:02:03.4", "62:03", "3723.4" into milliseconds. */
export function parseElapsed(s: string): number | null {
  const v = s.trim();
  if (!v) return null;
  const parts = v.split(':');
  if (parts.length > 3) return null;
  let total = 0;
  for (const part of parts) {
    if (!/^\d+(\.\d+)?$/.test(part)) return null;
    total = total * 60 + parseFloat(part);
  }
  return Math.round(total * 1000);
}

export const bibKey = (b: string | null | undefined) => (b ?? '').trim().toLowerCase();

export interface ResultRow {
  record: FinishRecord;
  runner: Runner | null;
  bib: string;
  name: string;
  gender: string;
  category: string;
  club: string;
  elapsed: number;
  pos: number;
  genderPos: number | null;
  catPos: number | null;
  registered: boolean;
}

export interface Results {
  rows: ResultRow[];
  /** times captured with "Mark time" that still need a BIB */
  unassigned: FinishRecord[];
  disqualified: ResultRow[];
  notFinished: Runner[];
  byBib: Map<string, Runner>;
  finishedBibs: Set<string>;
}

export function computeResults(s: Snapshot | null): Results {
  const empty: Results = {
    rows: [],
    unassigned: [],
    disqualified: [],
    notFinished: [],
    byBib: new Map(),
    finishedBibs: new Set(),
  };
  if (!s) return empty;
  const byBib = new Map<string, Runner>();
  s.runners.forEach((r) => byBib.set(bibKey(r.bib), r));
  const start = s.event.startMs ?? 0;
  const sorted = [...s.records].sort((a, b) => a.tsMs - b.tsMs || a.id - b.id);
  const unassigned = sorted.filter((r) => !r.bib);
  const rows: ResultRow[] = [];
  const disqualified: ResultRow[] = [];
  const gCount: Record<string, number> = {};
  const cCount: Record<string, number> = {};
  const finishedBibs = new Set<string>();
  let pos = 0;
  for (const rec of sorted) {
    if (!rec.bib) continue;
    const runner = byBib.get(bibKey(rec.bib)) ?? null;
    finishedBibs.add(bibKey(rec.bib));
    const base: ResultRow = {
      record: rec,
      runner,
      bib: runner?.bib ?? rec.bib,
      name: runner?.name ?? 'Unregistered runner',
      gender: runner?.gender ?? '—',
      category: runner?.category ?? '',
      club: runner?.club ?? '',
      elapsed: rec.tsMs - start,
      pos: 0,
      genderPos: null,
      catPos: null,
      registered: !!runner,
    };
    if (runner?.status === 'DQ') {
      disqualified.push(base);
      continue;
    }
    pos += 1;
    base.pos = pos;
    if (runner) {
      gCount[runner.gender] = (gCount[runner.gender] ?? 0) + 1;
      base.genderPos = gCount[runner.gender];
      if (runner.category) {
        const k = `${runner.gender}|${runner.category}`;
        cCount[k] = (cCount[k] ?? 0) + 1;
        base.catPos = cCount[k];
      }
    }
    rows.push(base);
  }
  const notFinished = s.runners.filter((r) => !finishedBibs.has(bibKey(r.bib)));
  return { rows, unassigned, disqualified, notFinished, byBib, finishedBibs };
}

export function categoriesOf(runners: Runner[]): string[] {
  return [...new Set(runners.map((r) => r.category).filter(Boolean))].sort();
}

export function raceState(ev: RaceEvent | null | undefined): 'none' | 'ready' | 'running' | 'closed' {
  if (!ev) return 'none';
  if (!ev.startMs) return 'ready';
  if (ev.endMs) return 'closed';
  return 'running';
}

export function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'race';
}
