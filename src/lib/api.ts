import { invoke } from '@tauri-apps/api/core';

export type Gender = 'Male' | 'Female' | 'Other';
export type RunnerStatus = '' | 'DNF' | 'DNS' | 'DQ';

export interface RaceEvent {
  id: number;
  name: string;
  eventDate: string;
  location: string;
  distanceKm: number;
  organizer: string;
  startMs: number | null;
  endMs: number | null;
  createdMs: number;
}
export type EventInput = Pick<RaceEvent, 'name' | 'eventDate' | 'location' | 'distanceKm' | 'organizer'>;

export interface Runner {
  id: number;
  eventId: number;
  bib: string;
  name: string;
  gender: Gender;
  category: string;
  phone: string;
  email: string;
  club: string;
  status: RunnerStatus;
}
export type RunnerInput = Omit<Runner, 'id' | 'eventId' | 'status'> & { id?: number | null; status?: RunnerStatus };

export interface FinishRecord {
  id: number;
  eventId: number;
  bib: string | null;
  tsMs: number;
  createdMs: number;
  source: string;
}

export interface Snapshot {
  event: RaceEvent;
  runners: Runner[];
  records: FinishRecord[];
}

export interface AppInfo {
  version: string;
  dataDir: string;
  defaultDir: string;
  dbPath: string;
  backupsDir: string;
  journalDir: string;
  lastBackupMs: number;
  storageError: string | null;
  os: string;
}

export interface BackupInfo {
  name: string;
  path: string;
  size: number;
  modifiedMs: number;
}

export interface ImportResult {
  added: number;
  updated: number;
  skipped: number;
}

/** Normalises errors coming back from Rust (always strings). */
export function errMsg(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e instanceof Error) return e.message;
  return String(e);
}

export const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const api = {
  appInfo: () => invoke<AppInfo>('app_info'),
  setDataDir: (path: string, mode: 'copy' | 'use_existing') => invoke<void>('set_data_dir', { path, mode }),
  folderHasData: (path: string) => invoke<boolean>('folder_has_data', { path }),
  openPath: (path: string) => invoke<void>('open_path', { path }),
  writeFile: (path: string, data: Uint8Array) => invoke<void>('write_file', { path, data: Array.from(data) }),

  backupNow: () => invoke<BackupInfo>('backup_now'),
  backups: () => invoke<BackupInfo[]>('backups'),
  restoreBackup: (path: string) => invoke<void>('restore_backup', { path }),

  listEvents: () => invoke<RaceEvent[]>('list_events'),
  createEvent: (input: EventInput, copyFrom: number | null) => invoke<RaceEvent>('create_event', { input, copyFrom }),
  updateEvent: (id: number, input: EventInput) => invoke<RaceEvent>('update_event', { id, input }),
  deleteEvent: (id: number) => invoke<void>('delete_event', { id }),
  getActiveEvent: () => invoke<number | null>('get_active_event'),
  setActiveEvent: (id: number) => invoke<void>('set_active_event', { id }),
  startEvent: (id: number, startMs: number) => invoke<RaceEvent>('start_event', { id, startMs }),
  setStartTime: (id: number, startMs: number) => invoke<RaceEvent>('set_start_time', { id, startMs }),
  setEventClosed: (id: number, closed: boolean) => invoke<RaceEvent>('set_event_closed', { id, closed }),
  resetEvent: (id: number) => invoke<RaceEvent>('reset_event', { id }),

  listRunners: (eventId: number) => invoke<Runner[]>('list_runners', { eventId }),
  saveRunner: (eventId: number, input: RunnerInput) => invoke<Runner>('save_runner', { eventId, input }),
  setRunnerStatus: (id: number, status: RunnerStatus) => invoke<Runner>('set_runner_status', { id, status }),
  deleteRunner: (id: number) => invoke<void>('delete_runner', { id }),
  importRunners: (eventId: number, runners: RunnerInput[], updateExisting: boolean) =>
    invoke<ImportResult>('import_runners', { eventId, runners, updateExisting }),

  snapshot: (eventId: number) => invoke<Snapshot>('snapshot', { eventId }),
  addRecord: (eventId: number, bib: string | null, tsMs: number, source: string) =>
    invoke<FinishRecord>('add_record', { eventId, bib, tsMs, source }),
  updateRecord: (id: number, bib: string | null, tsMs: number) => invoke<FinishRecord>('update_record', { id, bib, tsMs }),
  deleteRecord: (id: number) => invoke<void>('delete_record', { id }),
  restoreRecord: (id: number) => invoke<FinishRecord>('restore_record', { id }),

  openDisplay: () => invoke<void>('open_display'),
};
