'use client';

import { useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { save } from '@tauri-apps/plugin-dialog';
import { Download, FileSpreadsheet, Pencil, Plus, Search, Trash2, Upload, Users } from 'lucide-react';
import { api, errMsg, Gender, Runner, RunnerInput, RunnerStatus } from '@/lib/api';
import { useStore } from '@/lib/store';
import { bibKey, categoriesOf } from '@/lib/results';
import { Badge, Button, Card, cx, Empty, Field, GenderBadge, Input, Modal, PageHeader, Select, useUI } from '../ui';

const blank: RunnerInput = { bib: '', name: '', gender: 'Male', category: '', phone: '', email: '', club: '' };

function RunnerForm({ open, edit, onClose }: { open: boolean; edit: Runner | null; onClose: () => void }) {
  const { snap, refresh, results } = useStore();
  const { toast } = useUI();
  const [f, setF] = useState<RunnerInput>(blank);
  const [again, setAgain] = useState(true);
  const [lastOpen, setLastOpen] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const bibRef = useRef<HTMLInputElement>(null);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) setF(edit ? { ...edit } : blank);
  }
  const cats = categoriesOf(snap?.runners ?? []);
  const clash = f.bib.trim() && results.byBib.get(bibKey(f.bib));
  const bibTaken = clash && clash.id !== edit?.id;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snap) return;
    try {
      await api.saveRunner(snap.event.id, { ...f, id: edit?.id ?? null });
      await refresh();
      toast('success', `${edit ? 'Updated' : 'Added'} ${f.name} (BIB ${f.bib})`);
      if (!edit && again) {
        setF({ ...blank, gender: f.gender, category: f.category });
        bibRef.current?.focus();
      } else onClose();
    } catch (er) {
      toast('error', errMsg(er));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={edit ? `Edit runner — BIB ${edit.bib}` : 'Add runner'}
      footer={
        <>
          {!edit && (
            <label className="mr-auto flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={again} onChange={(e) => setAgain(e.target.checked)} /> Add another after saving
            </label>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="rf" disabled={!f.bib.trim() || !f.name.trim() || !!bibTaken}>
            {edit ? 'Save' : 'Add runner'}
          </Button>
        </>
      }
    >
      <form id="rf" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <Field label="BIB number *" hint={bibTaken ? undefined : 'Must be unique in this marathon'}>
          <Input ref={bibRef} autoFocus required value={f.bib} onChange={(e) => setF({ ...f, bib: e.target.value })} className={cx('text-base font-bold', bibTaken && 'border-rose-400')} />
          {bibTaken && <span className="mt-1 block text-xs font-medium text-rose-600">Already used by {clash!.name}</span>}
        </Field>
        <Field label="Gender *">
          <Select value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value as Gender })}>
            <option>Male</option>
            <option>Female</option>
            <option>Other</option>
          </Select>
        </Field>
        <Field label="Full name *" className="col-span-2">
          <Input ref={nameRef} required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Category" hint="Optional, e.g. Open, Veteran 40+, U18">
          <Input list="cats" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
          <datalist id="cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Club / team" hint="Optional">
          <Input value={f.club} onChange={(e) => setF({ ...f, club: e.target.value })} />
        </Field>
        <Field label="Phone" hint="Optional">
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="Email" hint="Optional">
          <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
      </form>
    </Modal>
  );
}

// ---------- CSV import ----------
const COLS: { key: keyof RunnerInput; label: string; aliases: string[] }[] = [
  { key: 'bib', label: 'BIB', aliases: ['bib', 'bib no', 'bib number', 'bibno', 'number', 'no', 'chest no', 'chest number'] },
  { key: 'name', label: 'Name', aliases: ['name', 'full name', 'runner', 'runner name', 'participant', 'participant name'] },
  { key: 'gender', label: 'Gender', aliases: ['gender', 'sex'] },
  { key: 'category', label: 'Category', aliases: ['category', 'cat', 'age group', 'agegroup', 'division'] },
  { key: 'phone', label: 'Phone', aliases: ['phone', 'mobile', 'phone number', 'mobile number', 'contact'] },
  { key: 'email', label: 'Email', aliases: ['email', 'e-mail', 'mail', 'email address'] },
  { key: 'club', label: 'Club', aliases: ['club', 'team', 'organization', 'organisation'] },
];

function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { snap, refresh } = useStore();
  const { toast } = useUI();
  const [rows, setRows] = useState<string[][]>([]);
  const [header, setHeader] = useState<string[]>([]);
  const [map, setMap] = useState<Record<string, number>>({});
  const [fileName, setFileName] = useState('');
  const [update, setUpdate] = useState(true);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setRows([]);
    setHeader([]);
    setMap({});
    setFileName('');
  };
  const pick = (file: File) => {
    setFileName(file.name);
    Papa.parse<string[]>(file, {
      skipEmptyLines: 'greedy',
      complete: (res) => {
        const data = res.data.map((r) => r.map((c) => String(c ?? '').trim()));
        if (data.length < 2) return toast('error', 'The file has no data rows');
        const h = data[0].map((x) => x.replace(/^﻿/, ''));
        const m: Record<string, number> = {};
        COLS.forEach((c) => {
          const i = h.findIndex((x) => c.aliases.includes(x.toLowerCase()));
          if (i >= 0) m[c.key] = i;
        });
        setHeader(h);
        setRows(data.slice(1));
        setMap(m);
      },
      error: (e) => toast('error', e.message),
    });
  };
  const mapped: RunnerInput[] = useMemo(
    () =>
      rows.map((r) => {
        const g = (k: string) => (map[k] != null ? r[map[k]] ?? '' : '');
        return { bib: g('bib'), name: g('name'), gender: (g('gender') || 'Male') as Gender, category: g('category'), phone: g('phone'), email: g('email'), club: g('club') };
      }),
    [rows, map],
  );
  const valid = mapped.filter((r) => r.bib && r.name);

  const run = async () => {
    if (!snap) return;
    setBusy(true);
    try {
      const res = await api.importRunners(snap.event.id, valid, update);
      await refresh();
      toast('success', `Import done: ${res.added} added, ${res.updated} updated${res.skipped ? `, ${res.skipped} skipped` : ''}`);
      reset();
      onClose();
    } catch (e) {
      toast('error', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { reset(); onClose(); }}
      title="Import runners from CSV / Excel"
      width="max-w-3xl"
      footer={
        <>
          {rows.length > 0 && (
            <label className="mr-auto flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={update} onChange={(e) => setUpdate(e.target.checked)} /> Update runners whose BIB already exists
            </label>
          )}
          <Button onClick={() => { reset(); onClose(); }}>Cancel</Button>
          <Button variant="primary" disabled={!valid.length || busy || map.bib == null || map.name == null} onClick={run}>
            Import {valid.length || ''} runners
          </Button>
        </>
      }
    >
      <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} />
      {rows.length === 0 ? (
        <button onClick={() => fileRef.current?.click()} className="flex w-full flex-col items-center rounded-2xl border-2 border-dashed border-slate-300 px-6 py-12 text-center transition hover:border-indigo-400 hover:bg-indigo-50/40">
          <FileSpreadsheet size={36} className="mb-3 text-indigo-500" />
          <div className="font-semibold text-slate-800">Choose a CSV file</div>
          <div className="mt-1 max-w-md text-sm text-slate-500">
            Columns are detected automatically: <b>bib, name, gender</b> (required) and <b>category, phone, email, club</b> (optional). From Excel, use <i>File → Save As → CSV UTF-8</i>.
          </div>
        </button>
      ) : (
        <>
          <div className="mb-4 flex items-center justify-between">
            <div className="text-sm text-slate-600">
              <b>{fileName}</b> — {rows.length} rows, <b className="text-emerald-700">{valid.length} valid</b>
              {rows.length - valid.length > 0 && <span className="text-amber-700"> · {rows.length - valid.length} missing BIB or name</span>}
            </div>
            <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>Choose another file</Button>
          </div>
          <div className="mb-4 grid grid-cols-4 gap-3">
            {COLS.map((c) => (
              <Field key={c.key} label={c.label + (c.key === 'bib' || c.key === 'name' ? ' *' : '')}>
                <Select value={map[c.key] ?? ''} onChange={(e) => setMap({ ...map, [c.key]: e.target.value === '' ? (undefined as unknown as number) : Number(e.target.value) })} className={cx((c.key === 'bib' || c.key === 'name') && map[c.key] == null && 'border-rose-400')}>
                  <option value="">— not in file —</option>
                  {header.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                <tr>{['BIB', 'Name', 'Gender', 'Category', 'Phone', 'Email'].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody>
                {mapped.slice(0, 8).map((r, i) => (
                  <tr key={i} className={cx('border-t border-slate-100', !(r.bib && r.name) && 'bg-amber-50')}>
                    <td className="px-3 py-1.5 font-bold">{r.bib}</td>
                    <td className="px-3 py-1.5">{r.name}</td>
                    <td className="px-3 py-1.5">{r.gender}</td>
                    <td className="px-3 py-1.5">{r.category}</td>
                    <td className="px-3 py-1.5">{r.phone}</td>
                    <td className="px-3 py-1.5">{r.email}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {mapped.length > 8 && <div className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-xs text-slate-500">…and {mapped.length - 8} more</div>}
          </div>
        </>
      )}
    </Modal>
  );
}

export default function RunnersPage() {
  const { snap, results, refresh, setPage } = useStore();
  const { toast, confirm } = useUI();
  const [q, setQ] = useState('');
  const [gf, setGf] = useState('All');
  const [sf, setSf] = useState('All');
  const [form, setForm] = useState<{ open: boolean; edit: Runner | null }>({ open: false, edit: null });
  const [imp, setImp] = useState(false);

  if (!snap) {
    return <Card><Empty icon={<Users />} title="No marathon selected" action={<Button variant="primary" onClick={() => setPage('events')}>Go to Marathons</Button>} /></Card>;
  }

  const statusOf = (r: Runner) => (results.finishedBibs.has(bibKey(r.bib)) ? (r.status === 'DQ' ? 'DQ' : 'Finished') : r.status || (snap.event.startMs ? 'On course' : 'Registered'));
  const list = snap.runners.filter((r) => {
    const s = q.trim().toLowerCase();
    if (s && !`${r.bib} ${r.name} ${r.phone} ${r.email} ${r.club}`.toLowerCase().includes(s)) return false;
    if (gf !== 'All' && r.gender !== gf) return false;
    if (sf !== 'All' && statusOf(r) !== sf) return false;
    return true;
  });
  const counts = { Male: 0, Female: 0, Other: 0 } as Record<string, number>;
  snap.runners.forEach((r) => (counts[r.gender] = (counts[r.gender] ?? 0) + 1));

  const setStatus = async (r: Runner, s: RunnerStatus) => {
    try {
      await api.setRunnerStatus(r.id, s);
      await refresh();
      toast('success', s ? `BIB ${r.bib} marked ${s}` : `BIB ${r.bib} status cleared`);
    } catch (e) {
      toast('error', errMsg(e));
    }
  };
  const del = async (r: Runner) => {
    const fin = results.finishedBibs.has(bibKey(r.bib));
    const ok = await confirm({
      title: `Delete ${r.name}?`,
      danger: true,
      confirmLabel: 'Delete runner',
      text: fin ? <>BIB <b>{r.bib}</b> already has a finish time. The time stays, but it will show as an <b>unregistered</b> BIB.</> : <>BIB <b>{r.bib}</b> will be removed from this marathon.</>,
    });
    if (!ok) return;
    try {
      await api.deleteRunner(r.id);
      await refresh();
      toast('success', 'Runner deleted');
    } catch (e) {
      toast('error', errMsg(e));
    }
  };
  const template = async () => {
    const path = await save({ defaultPath: 'runners-template.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (!path) return;
    const csv = '﻿bib,name,gender,category,phone,email,club\r\n101,Runner One,Male,Open,01700000000,runner1@example.com,\r\n102,Runner Two,Female,Open,,,\r\n';
    await api.writeFile(path, new TextEncoder().encode(csv)).then(() => toast('success', 'Template saved')).catch((e) => toast('error', errMsg(e)));
  };
  const exportRunners = async () => {
    const path = await save({ defaultPath: 'runners.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (!path) return;
    const csv = '﻿' + Papa.unparse([['bib', 'name', 'gender', 'category', 'phone', 'email', 'club', 'status'], ...snap.runners.map((r) => [r.bib, r.name, r.gender, r.category, r.phone, r.email, r.club, r.status])]);
    await api.writeFile(path, new TextEncoder().encode(csv)).then(() => toast('success', 'Runner list exported')).catch((e) => toast('error', errMsg(e)));
  };

  const statusBadge = (s: string) =>
    s === 'Finished' ? <Badge tone="green">Finished</Badge> : s === 'On course' ? <Badge tone="indigo">On course</Badge> : s === 'Registered' ? <Badge>Registered</Badge> : <Badge tone="red">{s}</Badge>;

  return (
    <>
      <PageHeader
        title="Runners"
        subtitle={
          <>
            {snap.runners.length} registered · {counts.Male} male · {counts.Female} female{counts.Other ? ` · ${counts.Other} other` : ''}
          </>
        }
        actions={
          <>
            <Button variant="ghost" onClick={template}>
              <Download size={16} /> CSV template
            </Button>
            <Button onClick={exportRunners} disabled={!snap.runners.length}>
              <Download size={16} /> Export list
            </Button>
            <Button onClick={() => setImp(true)}>
              <Upload size={16} /> Import CSV
            </Button>
            <Button variant="primary" onClick={() => setForm({ open: true, edit: null })}>
              <Plus size={16} /> Add runner
            </Button>
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <div className="relative min-w-[260px] flex-1">
            <Search size={16} className="absolute left-3 top-3 text-slate-400" />
            <Input className="pl-9" placeholder="Search BIB, name, phone, email…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select className="w-40" value={gf} onChange={(e) => setGf(e.target.value)}>
            <option value="All">All genders</option>
            <option>Male</option>
            <option>Female</option>
            <option>Other</option>
          </Select>
          <Select className="w-44" value={sf} onChange={(e) => setSf(e.target.value)}>
            <option value="All">All statuses</option>
            <option>Registered</option>
            <option>On course</option>
            <option>Finished</option>
            <option>DNF</option>
            <option>DNS</option>
            <option>DQ</option>
          </Select>
        </div>
        {snap.runners.length === 0 ? (
          <Empty
            icon={<Users />}
            title="No runners yet"
            text="Import your registration sheet as CSV or add runners one by one. You can also time the race without a list — names show up once BIBs are added."
            action={
              <div className="flex gap-2">
                <Button onClick={() => setImp(true)}><Upload size={16} /> Import CSV</Button>
                <Button variant="primary" onClick={() => setForm({ open: true, edit: null })}><Plus size={16} /> Add runner</Button>
              </div>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-slate-400">
                  <th className="px-5 py-3 font-semibold">BIB</th>
                  <th className="py-3 font-semibold">Name</th>
                  <th className="py-3 font-semibold">Gender</th>
                  <th className="py-3 font-semibold">Category</th>
                  <th className="py-3 font-semibold">Phone</th>
                  <th className="py-3 font-semibold">Email</th>
                  <th className="py-3 font-semibold">Status</th>
                  <th className="py-3 pr-5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => {
                  const s = statusOf(r);
                  return (
                    <tr key={r.id} className="group border-t border-slate-100 hover:bg-slate-50/70">
                      <td className="px-5 py-2.5 text-base font-bold">{r.bib}</td>
                      <td className="py-2.5 font-medium text-slate-900">
                        {r.name}
                        {r.club && <div className="text-xs font-normal text-slate-400">{r.club}</div>}
                      </td>
                      <td className="py-2.5"><GenderBadge g={r.gender} /></td>
                      <td className="py-2.5 text-slate-600">{r.category || <span className="text-slate-300">—</span>}</td>
                      <td className="py-2.5 text-slate-600">{r.phone || <span className="text-slate-300">—</span>}</td>
                      <td className="max-w-[200px] truncate py-2.5 text-slate-600">{r.email || <span className="text-slate-300">—</span>}</td>
                      <td className="py-2.5">{statusBadge(s)}</td>
                      <td className="py-2 pr-5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Select
                            value={r.status}
                            onChange={(e) => setStatus(r, e.target.value as RunnerStatus)}
                            size="sm"
                            className="w-44"
                            title="Set DNF / DNS / DQ"
                          >
                            <option value="">Status: OK</option>
                            <option value="DNF">DNF – did not finish</option>
                            <option value="DNS">DNS – did not start</option>
                            <option value="DQ">DQ – disqualified</option>
                          </Select>
                          <Button size="sm" variant="ghost" onClick={() => setForm({ open: true, edit: r })}><Pencil size={14} /></Button>
                          <Button size="sm" variant="ghost" className="text-rose-600 hover:bg-rose-50" onClick={() => del(r)}><Trash2 size={14} /></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {list.length === 0 && (
                  <tr><td colSpan={8} className="py-10 text-center text-slate-400">No runners match your filters</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <RunnerForm open={form.open} edit={form.edit} onClose={() => setForm({ open: false, edit: null })} />
      <ImportModal open={imp} onClose={() => setImp(false)} />
    </>
  );
}
