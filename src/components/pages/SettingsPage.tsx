'use client';

import { useCallback, useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { ArchiveRestore, DatabaseBackup, FolderOpen, FolderSync, HardDrive, History, RotateCcw, ShieldCheck } from 'lucide-react';
import { api, BackupInfo, errMsg } from '@/lib/api';
import { useStore } from '@/lib/store';
import { fmtDateTime } from '@/lib/results';
import { Badge, Button, Card, PageHeader, useUI } from '../ui';

const size = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function PathBox({ label, path }: { label: string; path: string }) {
  const { toast } = useUI();
  return (
    <div>
      <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="flex items-center gap-2">
        <code className="selectable flex-1 truncate rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] text-slate-700" title={path}>
          {path}
        </code>
        <Button size="sm" onClick={() => api.openPath(path).catch((e) => toast('error', errMsg(e)))}>
          <FolderOpen size={14} /> Open
        </Button>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const { info, refreshInfo, refresh } = useStore();
  const { toast, confirm } = useUI();
  const [list, setList] = useState<BackupInfo[]>([]);
  const [busy, setBusy] = useState(false);

  const loadBackups = useCallback(() => api.backups().then(setList).catch(() => setList([])), []);
  useEffect(() => {
    loadBackups();
    refreshInfo();
  }, [loadBackups, refreshInfo]);

  if (!info) return null;
  const isDefault = info.dataDir === info.defaultDir;

  const afterSwitch = async (msg: string) => {
    await refreshInfo();
    await refresh();
    await loadBackups();
    toast('success', msg);
  };

  const changeFolder = async () => {
    const picked = await open({ directory: true, multiple: false, title: 'Choose a folder for RaceTime data' });
    if (!picked || typeof picked !== 'string') return;
    setBusy(true);
    try {
      const has = await api.folderHasData(picked);
      if (has) {
        const ok = await confirm({
          title: 'This folder already has RaceTime data',
          text: <>Open the data stored in <b>{picked}</b>? Your current data stays untouched in <b>{info.dataDir}</b>.</>,
          confirmLabel: 'Use that data',
        });
        if (!ok) return;
        await api.setDataDir(picked, 'use_existing');
        await afterSwitch('Now using data from the selected folder');
      } else {
        const ok = await confirm({
          title: 'Move data to this folder?',
          text: <>All marathons, runners and times will be copied to <b>{picked}</b> and saved there from now on. The old copy is kept as a backup.</>,
          confirmLabel: 'Copy & switch',
        });
        if (!ok) return;
        await api.setDataDir(picked, 'copy');
        await afterSwitch('Data copied. RaceTime now saves to the new folder.');
      }
    } catch (e) {
      toast('error', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const useDefault = async () => {
    setBusy(true);
    try {
      const has = await api.folderHasData(info.defaultDir);
      const ok = await confirm({
        title: 'Switch back to the default folder?',
        text: has
          ? <>The default folder already contains RaceTime data, which will be opened. Data in the current folder stays there.</>
          : <>Your current data will be copied to the default folder.</>,
        confirmLabel: 'Switch',
      });
      if (!ok) return;
      await api.setDataDir(info.defaultDir, has ? 'use_existing' : 'copy');
      await afterSwitch('Using the default data folder');
    } catch (e) {
      toast('error', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const backupNow = async () => {
    try {
      const b = await api.backupNow();
      await loadBackups();
      await refreshInfo();
      toast('success', `Backup saved: ${b.name}`);
    } catch (e) {
      toast('error', errMsg(e));
    }
  };

  const restore = async (path: string, name: string) => {
    const ok = await confirm({
      title: 'Restore this backup?',
      danger: true,
      confirmLabel: 'Restore',
      text: <>All current data will be replaced with <b>{name}</b>. A safety backup of the current data is made first, so this can be undone.</>,
    });
    if (!ok) return;
    try {
      await api.restoreBackup(path);
      await afterSwitch('Backup restored');
    } catch (e) {
      toast('error', errMsg(e));
    }
  };

  const restoreFile = async () => {
    const p = await open({ multiple: false, title: 'Choose a RaceTime backup', filters: [{ name: 'RaceTime backup', extensions: ['db'] }] });
    if (p && typeof p === 'string') restore(p, p.split(/[\\/]/).pop() ?? p);
  };

  return (
    <>
      <PageHeader title="Settings & Data" subtitle={`RaceTime v${info.version} · all data is stored on this computer, nothing is sent online`} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card className="p-6">
          <div className="mb-5 flex items-start gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><HardDrive size={20} /></div>
            <div className="flex-1">
              <h2 className="flex items-center gap-2 text-base font-bold">Data folder {isDefault ? <Badge tone="indigo">Default</Badge> : <Badge tone="amber">Custom</Badge>}</h2>
              <p className="text-sm text-slate-500">Where marathons, runners and finish times are saved.</p>
            </div>
          </div>
          <div className="space-y-4">
            <PathBox label="Current folder" path={info.dataDir} />
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={changeFolder} disabled={busy}>
                <FolderSync size={16} /> Change folder…
              </Button>
              {!isDefault && (
                <Button onClick={useDefault} disabled={busy}>
                  <RotateCcw size={16} /> Use default folder
                </Button>
              )}
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              Tip: choose a folder on a different drive (e.g. <code>D:\RaceTime</code>) or a USB stick for extra safety. Avoid OneDrive/Dropbox folders during the race.
              Default location: <code className="selectable">{info.defaultDir}</code>
            </p>
          </div>
        </Card>

        <Card className="p-6">
          <div className="mb-5 flex items-start gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600"><ShieldCheck size={20} /></div>
            <div>
              <h2 className="text-base font-bold">How your data is protected</h2>
              <p className="text-sm text-slate-500">Designed so race results are never lost.</p>
            </div>
          </div>
          <ul className="space-y-2.5 text-sm text-slate-600">
            {[
              'Every entry is written to disk immediately (crash and power-cut safe database).',
              'Automatic backups: on app start, race start, race close, every 3 minutes while timing, and when closing the app.',
              'A plain-text journal of every finish entry is kept as a last-resort record.',
              'Deleted finish times can be restored; resets and deletes always save a backup first.',
            ].map((t) => (
              <li key={t} className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" /> {t}
              </li>
            ))}
          </ul>
          <div className="mt-4">
            <PathBox label="Finish journal (CSV)" path={info.journalDir} />
          </div>
        </Card>
      </div>

      <Card className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-6">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-600"><History size={20} /></div>
            <div>
              <h2 className="text-base font-bold">Backups</h2>
              <p className="text-sm text-slate-500">Last backup: {info.lastBackupMs ? fmtDateTime(info.lastBackupMs) : 'not yet this session'} · keeps the latest 80</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => api.openPath(info.backupsDir).catch((e) => toast('error', errMsg(e)))}>
              <FolderOpen size={16} /> Open folder
            </Button>
            <Button onClick={restoreFile}>
              <ArchiveRestore size={16} /> Restore from file…
            </Button>
            <Button variant="primary" onClick={backupNow}>
              <DatabaseBackup size={16} /> Back up now
            </Button>
          </div>
        </div>
        {list.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400">No backups yet</div>
        ) : (
          <div className="max-h-[420px] overflow-y-auto">
            <table className="w-full text-sm">
              <tbody>
                {list.slice(0, 40).map((b) => {
                  const label = b.name.replace(/^racetime-\d{8}-\d{6}-?/, '').replace(/\.db$/, '') || 'backup';
                  return (
                    <tr key={b.path} className="border-t border-slate-100 first:border-0 hover:bg-slate-50">
                      <td className="px-6 py-2.5 font-medium">{fmtDateTime(b.modifiedMs)}</td>
                      <td className="py-2.5"><Badge tone={label === 'manual' ? 'indigo' : label.startsWith('before') ? 'amber' : 'slate'}>{label}</Badge></td>
                      <td className="py-2.5 text-slate-500">{size(b.size)}</td>
                      <td className="py-2 pr-6 text-right">
                        <Button size="sm" variant="ghost" onClick={() => restore(b.path, b.name)}>
                          <ArchiveRestore size={14} /> Restore
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="mt-6 flex flex-wrap items-center justify-between gap-3 p-6">
        <div>
          <h2 className="text-base font-bold">About RaceTime</h2>
          <p className="text-sm text-slate-500">Offline marathon race timing · version {info.version} · MIT License</p>
        </div>
        <div className="text-right">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Developed by</div>
          <div className="selectable text-lg font-bold text-indigo-700">Rezwan Ahmed Sami</div>
        </div>
      </Card>
    </>
  );
}
