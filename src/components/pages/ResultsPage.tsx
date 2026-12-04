'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, FileDown, FileText, ListOrdered, Printer, Search, Sheet } from 'lucide-react';
import { errMsg, FinishRecord } from '@/lib/api';
import { useStore } from '@/lib/store';
import { categoriesOf, fmtClock, fmtElapsed, fmtPace, ResultRow } from '@/lib/results';
import { exportCsv, exportPdf, hasNonLatin, PdfScope } from '@/lib/exporter';
import { Badge, Button, Card, cx, Empty, GenderBadge, Input, PageHeader, Select, useUI } from '../ui';
import { RecordModal } from '../RecordModal';

type View = 'All' | 'Male' | 'Female' | 'Other';

function Medal({ p }: { p: number | null }) {
  if (p == null) return <span className="text-slate-300">—</span>;
  const c = p === 1 ? 'bg-amber-400 text-white' : p === 2 ? 'bg-slate-300 text-slate-800' : p === 3 ? 'bg-orange-300 text-white' : 'text-slate-700';
  return <span className={cx('tnum inline-grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-sm font-bold', c)}>{p}</span>;
}

function PrintSheet({ title, sub, rows, km, pos }: { title: string; sub: string; rows: ResultRow[]; km: number; pos: (r: ResultRow) => number | null }) {
  return createPortal(
    <div id="print-root" style={{ fontFamily: 'Segoe UI, Nirmala UI, Noto Sans Bengali, Arial, sans-serif', color: '#0f172a' }}>
      <div style={{ borderBottom: '2px solid #4f46e5', paddingBottom: 8, marginBottom: 10 }}>
        <div style={{ fontSize: 20, fontWeight: 800 }}>{title}</div>
        <div style={{ fontSize: 11, color: '#64748b' }}>{sub}</div>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10.5 }}>
        <thead>
          <tr style={{ background: '#f1f5f9', textAlign: 'left' }}>
            {['Pos', 'BIB', 'Name', 'Gender', 'G.Pos', 'Category', 'Time', 'Pace/km', 'Recorded at'].map((h) => (
              <th key={h} style={{ padding: '5px 6px', border: '1px solid #e2e8f0' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.record.id} style={{ breakInside: 'avoid' }}>
              <td style={{ padding: '4px 6px', border: '1px solid #e2e8f0', fontWeight: 700 }}>{pos(r)}</td>
              <td style={{ padding: '4px 6px', border: '1px solid #e2e8f0', fontWeight: 700 }}>{r.bib}</td>
              <td style={{ padding: '4px 6px', border: '1px solid #e2e8f0' }}>{r.name}</td>
              <td style={{ padding: '4px 6px', border: '1px solid #e2e8f0' }}>{r.gender}</td>
              <td style={{ padding: '4px 6px', border: '1px solid #e2e8f0' }}>{r.genderPos ?? ''}</td>
              <td style={{ padding: '4px 6px', border: '1px solid #e2e8f0' }}>{r.category}</td>
              <td style={{ padding: '4px 6px', border: '1px solid #e2e8f0', fontWeight: 700 }}>{fmtElapsed(r.elapsed)}</td>
              <td style={{ padding: '4px 6px', border: '1px solid #e2e8f0' }}>{fmtPace(r.elapsed, km)}</td>
              <td style={{ padding: '4px 6px', border: '1px solid #e2e8f0' }}>{fmtClock(r.record.tsMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ marginTop: 10, fontSize: 9, color: '#94a3b8' }}>Generated {new Date().toLocaleString()} · RaceTime</div>
    </div>,
    document.body,
  );
}

export default function ResultsPage() {
  const { snap, results, setPage } = useStore();
  const { toast } = useUI();
  const [view, setView] = useState<View>('All');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editRec, setEditRec] = useState<FinishRecord | null>(null);

  if (!snap) {
    return <Card><Empty icon={<ListOrdered />} title="No marathon selected" action={<Button variant="primary" onClick={() => setPage('events')}>Go to Marathons</Button>} /></Card>;
  }
  const ev = snap.event;
  const cats = categoriesOf(snap.runners);
  const pos = (r: ResultRow) => (cat ? r.catPos : view === 'All' ? r.pos : r.genderPos);
  const rows = results.rows.filter((r) => {
    if (view !== 'All' && r.gender !== view) return false;
    if (cat && r.category !== cat) return false;
    const s = q.trim().toLowerCase();
    if (s && !`${r.bib} ${r.name} ${r.club}`.toLowerCase().includes(s)) return false;
    return true;
  });
  const counts = { All: results.rows.length, Male: 0, Female: 0, Other: 0 } as Record<View, number>;
  results.rows.forEach((r) => {
    if (r.gender in counts) counts[r.gender as View]++;
  });
  const out = results.notFinished.filter((r) => r.status);

  const doPdf = async (scope: PdfScope) => {
    setMenu(false);
    if (hasNonLatin(results.rows)) {
      toast('warning', 'Some names use Bangla or other non-Latin letters, which the PDF export cannot draw. Use “Print / Save as PDF” instead for those.');
    }
    setBusy(true);
    try {
      const p = await exportPdf(ev, results, snap.runners, scope);
      if (p) toast('success', `PDF saved: ${p}`);
    } catch (e) {
      toast('error', errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const doCsv = async () => {
    setMenu(false);
    try {
      const p = await exportCsv(ev, results);
      if (p) toast('success', `CSV saved: ${p}`);
    } catch (e) {
      toast('error', errMsg(e));
    }
  };
  const doPrint = () => {
    setMenu(false);
    setTimeout(() => window.print(), 50);
  };

  const viewLabel = `${view === 'All' ? 'Overall' : view}${cat ? ` · ${cat}` : ''}`;

  return (
    <>
      <PageHeader
        title="Results"
        subtitle={`${results.rows.length} finishers · positions update instantly when times are corrected`}
        actions={
          <div className="relative">
            <Button variant="primary" onClick={() => setMenu(!menu)} disabled={busy}>
              <FileDown size={16} /> Export results <ChevronDown size={14} />
            </Button>
            {menu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
                <div className="absolute right-0 z-20 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl animate-[pop_.12s_ease-out]">
                  {([
                    ['overall', 'PDF — Overall ranking', 'All finishers in one list'],
                    ['gender', 'PDF — Male & Female', 'Separate ranking per gender'],
                    ['full', 'PDF — Complete report', 'Overall, gender, categories and DNF/DQ'],
                  ] as const).map(([s, t, d]) => (
                    <button key={s} onClick={() => doPdf(s)} className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-slate-50">
                      <FileText size={18} className="mt-0.5 text-rose-500" />
                      <div>
                        <div className="text-sm font-semibold">{t}</div>
                        <div className="text-xs text-slate-500">{d}</div>
                      </div>
                    </button>
                  ))}
                  <div className="my-1 border-t border-slate-100" />
                  <button onClick={doCsv} className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-slate-50">
                    <Sheet size={18} className="mt-0.5 text-emerald-600" />
                    <div>
                      <div className="text-sm font-semibold">CSV / Excel</div>
                      <div className="text-xs text-slate-500">Opens in Excel or Google Sheets</div>
                    </div>
                  </button>
                  <button onClick={doPrint} className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-slate-50">
                    <Printer size={18} className="mt-0.5 text-slate-600" />
                    <div>
                      <div className="text-sm font-semibold">Print / Save as PDF</div>
                      <div className="text-xs text-slate-500">Prints the current view ({viewLabel}). Supports Bangla names.</div>
                    </div>
                  </button>
                </div>
              </>
            )}
          </div>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <div className="flex rounded-xl bg-slate-100 p-1">
            {(['All', 'Male', 'Female', 'Other'] as View[])
              .filter((v) => v !== 'Other' || counts.Other > 0)
              .map((v) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={cx('flex items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-semibold transition', view === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
                >
                  {v === 'All' ? 'Overall' : v}
                  <span className="tnum rounded-full bg-slate-200/70 px-1.5 text-[11px]">{counts[v]}</span>
                </button>
              ))}
          </div>
          {cats.length > 0 && (
            <Select className="w-48" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">All categories</option>
              {cats.map((c) => <option key={c}>{c}</option>)}
            </Select>
          )}
          <div className="relative ml-auto w-72">
            <Search size={16} className="absolute left-3 top-3 text-slate-400" />
            <Input className="pl-9" placeholder="Find BIB or name…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>

        {results.rows.length === 0 ? (
          <Empty icon={<ListOrdered />} title="No finishers yet" text="Results appear here live as times are recorded at the finish line." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-slate-400">
                  <th className="px-5 py-3 font-semibold">{cat ? 'Cat. pos' : view === 'All' ? 'Pos' : `${view} pos`}</th>
                  <th className="py-3 font-semibold">BIB</th>
                  <th className="py-3 font-semibold">Runner</th>
                  <th className="py-3 font-semibold">Gender</th>
                  {view === 'All' && !cat && <th className="py-3 font-semibold">Gender pos</th>}
                  {(view !== 'All' || cat) && <th className="py-3 font-semibold">Overall</th>}
                  <th className="py-3 font-semibold">Category</th>
                  <th className="py-3 font-semibold">Finish time</th>
                  <th className="py-3 font-semibold">Pace /km</th>
                  <th className="py-3 pr-5 font-semibold">Recorded at</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.record.id} onClick={() => setEditRec(r.record)} className={cx('cursor-pointer border-t border-slate-100 hover:bg-indigo-50/40', Date.now() - r.record.createdMs < 4000 && 'row-new')} title="Click to correct BIB or time">
                    <td className="px-5 py-2.5"><Medal p={pos(r)} /></td>
                    <td className="py-2.5 text-base font-bold">{r.bib}</td>
                    <td className="py-2.5">
                      <div className={cx('font-semibold', r.registered ? 'text-slate-900' : 'text-amber-700')}>{r.name}</div>
                      {r.club && <div className="text-xs text-slate-400">{r.club}</div>}
                    </td>
                    <td className="py-2.5"><GenderBadge g={r.gender} /></td>
                    {view === 'All' && !cat && <td className="tnum py-2.5 font-semibold text-slate-600">{r.genderPos ?? '—'}</td>}
                    {(view !== 'All' || cat) && <td className="tnum py-2.5 font-semibold text-slate-600">{r.pos}</td>}
                    <td className="py-2.5 text-slate-600">{r.category || <span className="text-slate-300">—</span>}</td>
                    <td className="tnum py-2.5 text-base font-bold text-slate-900">{fmtElapsed(r.elapsed)}</td>
                    <td className="tnum py-2.5 text-slate-500">{fmtPace(r.elapsed, ev.distanceKm)}</td>
                    <td className="tnum py-2.5 pr-5 text-slate-500">{fmtClock(r.record.tsMs)}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={10} className="py-10 text-center text-slate-400">No results match</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {(out.length > 0 || results.disqualified.length > 0 || results.unassigned.length > 0) && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {(out.length > 0 || results.disqualified.length > 0) && (
            <Card className="p-5">
              <h2 className="mb-3 text-base font-bold">Not ranked</h2>
              <div className="flex flex-wrap gap-2">
                {results.disqualified.map((r) => <Badge key={r.record.id} tone="red">DQ · {r.bib} {r.name}</Badge>)}
                {out.map((r) => <Badge key={r.id} tone={r.status === 'DNS' ? 'slate' : 'red'}>{r.status} · {r.bib} {r.name}</Badge>)}
              </div>
            </Card>
          )}
          {results.unassigned.length > 0 && (
            <Card className="border-amber-200 bg-amber-50/50 p-5">
              <h2 className="mb-1 text-base font-bold text-amber-900">{results.unassigned.length} time(s) still need a BIB</h2>
              <p className="mb-3 text-sm text-amber-800">They are not ranked until a BIB is assigned.</p>
              <div className="flex flex-wrap gap-2">
                {results.unassigned.map((u) => (
                  <button key={u.id} onClick={() => setEditRec(u)} className="tnum rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-bold hover:bg-amber-100">
                    {fmtElapsed(u.tsMs - (ev.startMs ?? 0))}
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      <PrintSheet
        title={`${ev.name} — Results (${viewLabel})`}
        sub={[ev.eventDate, ev.location, `${ev.distanceKm} km`, ev.organizer && `Organized by ${ev.organizer}`].filter(Boolean).join(' · ')}
        rows={rows}
        km={ev.distanceKm}
        pos={pos}
      />
      <RecordModal record={editRec} onClose={() => setEditRec(null)} />
    </>
  );
}
