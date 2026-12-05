mod store;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use store::*;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

const AUTO_BACKUP_EVERY_MS: i64 = 3 * 60 * 1000;

pub struct AppState {
    store: Mutex<Option<Store>>,
    dirty: AtomicBool,
    last_backup_ms: AtomicI64,
    settings_path: PathBuf,
    default_dir: PathBuf,
    startup_error: Mutex<Option<String>>,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Settings {
    data_dir: Option<String>,
}

fn read_settings(p: &Path) -> Settings {
    fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_settings(p: &Path, s: &Settings) -> R<()> {
    if let Some(d) = p.parent() {
        fs::create_dir_all(d).map_err(err)?;
    }
    let tmp = p.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_string_pretty(s).map_err(err)?).map_err(err)?;
    fs::rename(&tmp, p).map_err(err)
}

impl AppState {
    /// Runs `f` against the open store. Marks the data as changed when `write` is true.
    fn with<T>(&self, write: bool, f: impl FnOnce(&mut Store) -> R<T>) -> R<T> {
        let mut g = self.store.lock().map_err(|_| "Storage is busy, try again".to_string())?;
        let s = g.as_mut().ok_or_else(|| {
            self.startup_error
                .lock()
                .ok()
                .and_then(|e| e.clone())
                .unwrap_or_else(|| "Data storage is not open".into())
        })?;
        let out = f(s);
        if write && out.is_ok() {
            self.dirty.store(true, Ordering::SeqCst);
        }
        out
    }

    fn backup(&self, label: &str) -> R<BackupInfo> {
        let b = self.with(false, |s| s.backup(label))?;
        self.dirty.store(false, Ordering::SeqCst);
        self.last_backup_ms.store(now_ms(), Ordering::SeqCst);
        Ok(b)
    }
}

// ---------------- app / settings ----------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    data_dir: String,
    default_dir: String,
    db_path: String,
    backups_dir: String,
    journal_dir: String,
    last_backup_ms: i64,
    storage_error: Option<String>,
    os: String,
}

#[tauri::command]
fn app_info(app: AppHandle, st: State<AppState>) -> AppInfo {
    let g = st.store.lock().unwrap();
    let dir = g
        .as_ref()
        .map(|s| s.dir.clone())
        .unwrap_or_else(|| st.default_dir.clone());
    AppInfo {
        version: app.package_info().version.to_string(),
        data_dir: dir.to_string_lossy().into(),
        default_dir: st.default_dir.to_string_lossy().into(),
        db_path: dir.join(DB_FILE).to_string_lossy().into(),
        backups_dir: dir.join(BACKUP_DIR).to_string_lossy().into(),
        journal_dir: dir.join(JOURNAL_DIR).to_string_lossy().into(),
        last_backup_ms: st.last_backup_ms.load(Ordering::SeqCst),
        storage_error: st.startup_error.lock().unwrap().clone(),
        os: std::env::consts::OS.into(),
    }
}

/// Switch the data folder.
/// mode = "copy": copy current data into the new (empty) folder and use it.
/// mode = "use_existing": the folder already contains RaceTime data — open it.
#[tauri::command]
fn set_data_dir(st: State<AppState>, path: String, mode: String) -> R<()> {
    let target = PathBuf::from(path.trim());
    if !target.is_absolute() {
        return Err("Please choose a full folder path".into());
    }
    fs::create_dir_all(&target).map_err(|e| format!("Cannot use this folder: {e}"))?;
    // write-permission check
    let probe = target.join(".racetime-write-test");
    fs::write(&probe, b"ok").map_err(|e| format!("Folder is not writable: {e}"))?;
    let _ = fs::remove_file(&probe);

    let target_db = target.join(DB_FILE);
    let mut g = st.store.lock().map_err(err)?;
    if let Some(cur) = g.as_ref() {
        if same_path(&cur.dir, &target) {
            return Ok(());
        }
    }
    if target_db.exists() {
        if mode != "use_existing" {
            return Err("EXISTS".into());
        }
        validate_db(&target_db)?;
    } else if let Some(cur) = g.as_ref() {
        cur.backup("before-move")?;
        cur.copy_to(&target_db)?;
        // copy journals too (best effort)
        let jsrc = cur.dir.join(JOURNAL_DIR);
        let jdst = target.join(JOURNAL_DIR);
        let _ = fs::create_dir_all(&jdst);
        if let Ok(rd) = fs::read_dir(&jsrc) {
            for e in rd.flatten() {
                let _ = fs::copy(e.path(), jdst.join(e.file_name()));
            }
        }
    }
    let new_store = Store::open(&target)?;
    if let Some(old) = g.take() {
        old.checkpoint();
        drop(old);
    }
    *g = Some(new_store);
    *st.startup_error.lock().unwrap() = None;
    let def = same_path(&target, &st.default_dir);
    write_settings(
        &st.settings_path,
        &Settings { data_dir: if def { None } else { Some(target.to_string_lossy().into()) } },
    )?;
    Ok(())
}

fn same_path(a: &Path, b: &Path) -> bool {
    let ca = fs::canonicalize(a).unwrap_or_else(|_| a.to_path_buf());
    let cb = fs::canonicalize(b).unwrap_or_else(|_| b.to_path_buf());
    ca == cb
}

#[tauri::command]
fn folder_has_data(path: String) -> bool {
    Path::new(&path).join(DB_FILE).exists()
}

#[tauri::command]
fn open_path(path: String) -> R<()> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err("Path does not exist".into());
    }
    #[cfg(target_os = "windows")]
    let cmd = "explorer";
    #[cfg(target_os = "macos")]
    let cmd = "open";
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let cmd = "xdg-open";
    std::process::Command::new(cmd).arg(&p).spawn().map(|_| ()).map_err(err)
}

#[tauri::command]
fn write_file(path: String, data: Vec<u8>) -> R<()> {
    let p = PathBuf::from(&path);
    let tmp = p.with_extension("racetime-tmp");
    fs::write(&tmp, &data).map_err(|e| format!("Could not save file: {e}"))?;
    if p.exists() {
        let _ = fs::remove_file(&p);
    }
    fs::rename(&tmp, &p).map_err(|e| format!("Could not save file: {e}"))
}

// ---------------- backups ----------------

#[tauri::command]
fn backup_now(st: State<AppState>) -> R<BackupInfo> {
    st.backup("manual")
}

#[tauri::command]
fn backups(st: State<AppState>) -> R<Vec<BackupInfo>> {
    st.with(false, |s| Ok(list_backups(&s.dir)))
}

#[tauri::command]
fn restore_backup(st: State<AppState>, path: String) -> R<()> {
    let src = PathBuf::from(&path);
    validate_db(&src)?;
    let mut g = st.store.lock().map_err(err)?;
    let cur = g.take().ok_or("Data storage is not open")?;
    let dir = cur.dir.clone();
    // Safety copy of what we are about to replace
    if let Err(e) = cur.backup("before-restore") {
        *g = Some(cur);
        return Err(format!("Could not create safety backup: {e}"));
    }
    // Copy the backup to a temp file first (the source may live in the backups folder)
    let tmp = dir.join("restore.tmp");
    if let Err(e) = fs::copy(&src, &tmp) {
        *g = Some(cur);
        return Err(err(e));
    }
    cur.checkpoint();
    drop(cur);
    let db = dir.join(DB_FILE);
    for ext in ["db-wal", "db-shm"] {
        let _ = fs::remove_file(db.with_extension(ext));
    }
    fs::rename(&tmp, &db).map_err(err)?;
    *g = Some(Store::open(&dir)?);
    st.dirty.store(false, Ordering::SeqCst);
    Ok(())
}

// ---------------- events ----------------

#[tauri::command]
fn list_events(st: State<AppState>) -> R<Vec<Event>> {
    st.with(false, |s| s.list_events())
}
#[tauri::command]
fn create_event(st: State<AppState>, input: EventInput, copy_from: Option<i64>) -> R<Event> {
    st.with(true, |s| {
        let ev = s.create_event(&input)?;
        if let Some(src) = copy_from {
            s.copy_runners(src, ev.id)?;
        }
        s.set_meta("active_event", &ev.id.to_string())?;
        Ok(ev)
    })
}
#[tauri::command]
fn update_event(st: State<AppState>, id: i64, input: EventInput) -> R<Event> {
    st.with(true, |s| s.update_event(id, &input))
}
#[tauri::command]
fn delete_event(st: State<AppState>, id: i64) -> R<()> {
    st.backup("before-delete-event")?;
    st.with(true, |s| s.delete_event(id))
}
#[tauri::command]
fn get_active_event(st: State<AppState>) -> R<Option<i64>> {
    st.with(false, |s| {
        let id = s.get_meta("active_event").and_then(|v| v.parse::<i64>().ok());
        Ok(id.filter(|i| s.get_event(*i).is_ok()))
    })
}
#[tauri::command]
fn set_active_event(st: State<AppState>, id: i64) -> R<()> {
    st.with(true, |s| s.set_meta("active_event", &id.to_string()))
}
#[tauri::command]
fn start_event(st: State<AppState>, id: i64, start_ms: i64) -> R<Event> {
    let ev = st.with(true, |s| s.start_event(id, start_ms))?;
    let _ = st.backup("race-start");
    Ok(ev)
}
#[tauri::command]
fn set_start_time(st: State<AppState>, id: i64, start_ms: i64) -> R<Event> {
    st.with(true, |s| s.set_start(id, start_ms))
}
#[tauri::command]
fn set_event_closed(st: State<AppState>, id: i64, closed: bool) -> R<Event> {
    let ev = st.with(true, |s| s.set_end(id, if closed { Some(now_ms()) } else { None }))?;
    if closed {
        let _ = st.backup("race-closed");
    }
    Ok(ev)
}
#[tauri::command]
fn reset_event(st: State<AppState>, id: i64) -> R<Event> {
    st.backup("before-reset")?;
    st.with(true, |s| s.reset_event(id))
}

// ---------------- runners ----------------

#[tauri::command]
fn list_runners(st: State<AppState>, event_id: i64) -> R<Vec<Runner>> {
    st.with(false, |s| s.list_runners(event_id))
}
#[tauri::command]
fn save_runner(st: State<AppState>, event_id: i64, input: RunnerInput) -> R<Runner> {
    st.with(true, |s| s.save_runner(event_id, &input))
}
#[tauri::command]
fn set_runner_status(st: State<AppState>, id: i64, status: String) -> R<Runner> {
    st.with(true, |s| s.set_runner_status(id, &status))
}
#[tauri::command]
fn delete_runner(st: State<AppState>, id: i64) -> R<()> {
    st.with(true, |s| s.delete_runner(id))
}
#[tauri::command]
fn import_runners(st: State<AppState>, event_id: i64, runners: Vec<RunnerInput>, update_existing: bool) -> R<ImportResult> {
    st.with(true, |s| s.import_runners(event_id, &runners, update_existing))
}

// ---------------- finish records ----------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    event: Event,
    runners: Vec<Runner>,
    records: Vec<Record>,
}

#[tauri::command]
fn snapshot(st: State<AppState>, event_id: i64) -> R<Snapshot> {
    st.with(false, |s| {
        Ok(Snapshot { event: s.get_event(event_id)?, runners: s.list_runners(event_id)?, records: s.list_records(event_id)? })
    })
}
#[tauri::command]
fn add_record(st: State<AppState>, event_id: i64, bib: Option<String>, ts_ms: i64, source: String) -> R<Record> {
    st.with(true, |s| s.add_record(event_id, bib, ts_ms, &source))
}
#[tauri::command]
fn update_record(st: State<AppState>, id: i64, bib: Option<String>, ts_ms: i64) -> R<Record> {
    st.with(true, |s| s.update_record(id, bib, ts_ms))
}
#[tauri::command]
fn delete_record(st: State<AppState>, id: i64) -> R<()> {
    st.with(true, |s| s.delete_record(id))
}
#[tauri::command]
fn restore_record(st: State<AppState>, id: i64) -> R<Record> {
    st.with(true, |s| s.restore_record(id))
}

// ---------------- windows ----------------

// Must stay `async`: on Windows, creating a window from a synchronous command
// deadlocks WebView2 (blank window, then "Not responding").
#[tauri::command]
async fn open_display(app: AppHandle) -> R<()> {
    if let Some(w) = app.get_webview_window("display") {
        let _ = w.unminimize();
        let _ = w.show();
        return w.set_focus().map_err(err);
    }
    WebviewWindowBuilder::new(&app, "display", WebviewUrl::App("display/".into()))
        .title("RaceTime — Live Results")
        .inner_size(1280.0, 800.0)
        .min_inner_size(800.0, 500.0)
        .build()
        .map(|_| ())
        .map_err(err)
}

// ---------------- setup ----------------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build(),
                )?;
            }
            let cfg_dir = app.path().app_config_dir()?;
            let default_dir = app.path().app_local_data_dir()?.join("data");
            let settings_path = cfg_dir.join("settings.json");
            let settings = read_settings(&settings_path);
            let dir = settings.data_dir.map(PathBuf::from).unwrap_or_else(|| default_dir.clone());

            let (store, startup_error) = match Store::open(&dir) {
                Ok(s) => (Some(s), None),
                Err(e) => {
                    // Fall back to the default folder so the app still works (e.g. a USB drive was removed)
                    let msg = format!("Could not open data folder {}: {e}", dir.display());
                    match Store::open(&default_dir) {
                        Ok(s) => (Some(s), Some(format!("{msg}. Using the default folder instead."))),
                        Err(e2) => (None, Some(format!("{msg}; default folder also failed: {e2}"))),
                    }
                }
            };
            let state = AppState {
                store: Mutex::new(store),
                dirty: AtomicBool::new(false),
                last_backup_ms: AtomicI64::new(0),
                settings_path,
                default_dir,
                startup_error: Mutex::new(startup_error),
            };
            // Startup snapshot
            {
                let g = state.store.lock().unwrap();
                if let Some(s) = g.as_ref() {
                    if !s.is_empty() && s.backup("startup").is_ok() {
                        state.last_backup_ms.store(now_ms(), Ordering::SeqCst);
                    }
                }
            }
            app.manage(state);

            // Periodic auto-backup while data is changing
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_secs(30));
                let st = handle.state::<AppState>();
                let due = now_ms() - st.last_backup_ms.load(Ordering::SeqCst) >= AUTO_BACKUP_EVERY_MS;
                if st.dirty.load(Ordering::SeqCst) && due {
                    let _ = st.backup("auto");
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::Destroyed = event {
                    let app = window.app_handle();
                    let st = app.state::<AppState>();
                    if st.dirty.load(Ordering::SeqCst) {
                        let _ = st.backup("on-exit");
                    }
                    if let Ok(g) = st.store.lock() {
                        if let Some(s) = g.as_ref() {
                            s.checkpoint();
                        }
                    }
                    app.exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            set_data_dir,
            folder_has_data,
            open_path,
            write_file,
            backup_now,
            backups,
            restore_backup,
            list_events,
            create_event,
            update_event,
            delete_event,
            get_active_event,
            set_active_event,
            start_event,
            set_start_time,
            set_event_closed,
            reset_event,
            list_runners,
            save_runner,
            set_runner_status,
            delete_runner,
            import_runners,
            snapshot,
            add_record,
            update_record,
            delete_record,
            restore_record,
            open_display
        ])
        .run(tauri::generate_context!())
        .expect("error while running RaceTime");
}
