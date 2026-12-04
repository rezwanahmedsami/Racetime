//! Local storage for RaceTime.
//!
//! Reliability measures:
//! * SQLite in WAL mode with `synchronous=FULL` — every committed write is on disk.
//! * Finish records are never hard-deleted (soft delete), so mistakes can be undone.
//! * Every finish-line action is also appended to a plain-text CSV journal.
//! * Automatic snapshot backups (`VACUUM INTO`) on startup, periodically, and
//!   before any destructive operation (reset, delete event, restore).

use chrono::Local;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const DB_FILE: &str = "racetime.db";
pub const BACKUP_DIR: &str = "backups";
pub const JOURNAL_DIR: &str = "journal";
const MAX_BACKUPS: usize = 80;

pub type R<T> = Result<T, String>;
pub fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

// ---------- models ----------

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: i64,
    pub name: String,
    pub event_date: String,
    pub location: String,
    pub distance_km: f64,
    pub organizer: String,
    pub start_ms: Option<i64>,
    pub end_ms: Option<i64>,
    pub created_ms: i64,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EventInput {
    pub name: String,
    pub event_date: String,
    pub location: String,
    pub distance_km: f64,
    pub organizer: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Runner {
    pub id: i64,
    pub event_id: i64,
    pub bib: String,
    pub name: String,
    pub gender: String,
    pub category: String,
    pub phone: String,
    pub email: String,
    pub club: String,
    pub status: String,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RunnerInput {
    pub id: Option<i64>,
    pub bib: String,
    pub name: String,
    pub gender: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub club: String,
    #[serde(default)]
    pub status: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub id: i64,
    pub event_id: i64,
    pub bib: Option<String>,
    pub ts_ms: i64,
    pub created_ms: i64,
    pub source: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub added: usize,
    pub updated: usize,
    pub skipped: usize,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub modified_ms: i64,
}

// ---------- store ----------

pub struct Store {
    pub conn: Connection,
    pub dir: PathBuf,
}

impl Store {
    pub fn open(dir: &Path) -> R<Store> {
        fs::create_dir_all(dir).map_err(|e| format!("Cannot create data folder {}: {e}", dir.display()))?;
        fs::create_dir_all(dir.join(BACKUP_DIR)).map_err(err)?;
        fs::create_dir_all(dir.join(JOURNAL_DIR)).map_err(err)?;
        let conn = Connection::open(dir.join(DB_FILE)).map_err(err)?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=FULL;
             PRAGMA foreign_keys=ON;
             PRAGMA busy_timeout=5000;",
        )
        .map_err(err)?;
        let s = Store { conn, dir: dir.to_path_buf() };
        s.migrate()?;
        Ok(s)
    }

    fn migrate(&self) -> R<()> {
        self.conn
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 CREATE TABLE IF NOT EXISTS events(
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    event_date TEXT NOT NULL DEFAULT '',
                    location TEXT NOT NULL DEFAULT '',
                    distance_km REAL NOT NULL DEFAULT 10,
                    organizer TEXT NOT NULL DEFAULT '',
                    start_ms INTEGER,
                    end_ms INTEGER,
                    created_ms INTEGER NOT NULL);
                 CREATE TABLE IF NOT EXISTS runners(
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                    bib TEXT NOT NULL,
                    name TEXT NOT NULL,
                    gender TEXT NOT NULL DEFAULT 'Male',
                    category TEXT NOT NULL DEFAULT '',
                    phone TEXT NOT NULL DEFAULT '',
                    email TEXT NOT NULL DEFAULT '',
                    club TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT '',
                    created_ms INTEGER NOT NULL);
                 CREATE UNIQUE INDEX IF NOT EXISTS ux_runner_bib ON runners(event_id, bib COLLATE NOCASE);
                 CREATE TABLE IF NOT EXISTS records(
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                    bib TEXT,
                    ts_ms INTEGER NOT NULL,
                    created_ms INTEGER NOT NULL,
                    source TEXT NOT NULL DEFAULT 'bib',
                    deleted INTEGER NOT NULL DEFAULT 0);
                 CREATE INDEX IF NOT EXISTS ix_records_event ON records(event_id, deleted);
                 INSERT OR IGNORE INTO meta(key,value) VALUES('schema_version','1');",
            )
            .map_err(err)
    }

    pub fn is_empty(&self) -> bool {
        self.conn
            .query_row("SELECT COUNT(*) FROM events", [], |r| r.get::<_, i64>(0))
            .map(|c| c == 0)
            .unwrap_or(true)
    }

    pub fn checkpoint(&self) {
        let _ = self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
    }

    // ----- meta -----
    pub fn get_meta(&self, key: &str) -> Option<String> {
        self.conn
            .query_row("SELECT value FROM meta WHERE key=?1", [key], |r| r.get(0))
            .optional()
            .ok()
            .flatten()
    }
    pub fn set_meta(&self, key: &str, value: &str) -> R<()> {
        self.conn
            .execute(
                "INSERT INTO meta(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                params![key, value],
            )
            .map(|_| ())
            .map_err(err)
    }

    // ----- events -----
    fn row_event(r: &rusqlite::Row) -> rusqlite::Result<Event> {
        Ok(Event {
            id: r.get(0)?,
            name: r.get(1)?,
            event_date: r.get(2)?,
            location: r.get(3)?,
            distance_km: r.get(4)?,
            organizer: r.get(5)?,
            start_ms: r.get(6)?,
            end_ms: r.get(7)?,
            created_ms: r.get(8)?,
        })
    }
    const EV_COLS: &'static str =
        "id,name,event_date,location,distance_km,organizer,start_ms,end_ms,created_ms";

    pub fn list_events(&self) -> R<Vec<Event>> {
        let mut st = self
            .conn
            .prepare(&format!("SELECT {} FROM events ORDER BY created_ms DESC", Self::EV_COLS))
            .map_err(err)?;
        let rows = st.query_map([], Self::row_event).map_err(err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(err)
    }

    pub fn get_event(&self, id: i64) -> R<Event> {
        self.conn
            .query_row(&format!("SELECT {} FROM events WHERE id=?1", Self::EV_COLS), [id], Self::row_event)
            .map_err(|_| "Event not found".to_string())
    }

    pub fn create_event(&self, i: &EventInput) -> R<Event> {
        let name = i.name.trim();
        if name.is_empty() {
            return Err("Event name is required".into());
        }
        self.conn
            .execute(
                "INSERT INTO events(name,event_date,location,distance_km,organizer,created_ms) VALUES(?1,?2,?3,?4,?5,?6)",
                params![name, i.event_date.trim(), i.location.trim(), sane_dist(i.distance_km), i.organizer.trim(), now_ms()],
            )
            .map_err(err)?;
        self.get_event(self.conn.last_insert_rowid())
    }

    pub fn update_event(&self, id: i64, i: &EventInput) -> R<Event> {
        let name = i.name.trim();
        if name.is_empty() {
            return Err("Event name is required".into());
        }
        self.conn
            .execute(
                "UPDATE events SET name=?1,event_date=?2,location=?3,distance_km=?4,organizer=?5 WHERE id=?6",
                params![name, i.event_date.trim(), i.location.trim(), sane_dist(i.distance_km), i.organizer.trim(), id],
            )
            .map_err(err)?;
        self.get_event(id)
    }

    pub fn delete_event(&mut self, id: i64) -> R<()> {
        let tx = self.conn.transaction().map_err(err)?;
        tx.execute("DELETE FROM records WHERE event_id=?1", [id]).map_err(err)?;
        tx.execute("DELETE FROM runners WHERE event_id=?1", [id]).map_err(err)?;
        tx.execute("DELETE FROM events WHERE id=?1", [id]).map_err(err)?;
        tx.commit().map_err(err)
    }

    pub fn start_event(&self, id: i64, start_ms: i64) -> R<Event> {
        let ev = self.get_event(id)?;
        if ev.start_ms.is_some() {
            return Err("Race is already started".into());
        }
        self.conn
            .execute("UPDATE events SET start_ms=?1, end_ms=NULL WHERE id=?2", params![start_ms, id])
            .map_err(err)?;
        self.journal(id, "START", None, None, Some(start_ms));
        self.get_event(id)
    }

    pub fn set_start(&self, id: i64, start_ms: i64) -> R<Event> {
        self.conn
            .execute("UPDATE events SET start_ms=?1 WHERE id=?2", params![start_ms, id])
            .map_err(err)?;
        self.journal(id, "ADJUST_START", None, None, Some(start_ms));
        self.get_event(id)
    }

    pub fn set_end(&self, id: i64, end_ms: Option<i64>) -> R<Event> {
        self.conn
            .execute("UPDATE events SET end_ms=?1 WHERE id=?2", params![end_ms, id])
            .map_err(err)?;
        self.journal(id, if end_ms.is_some() { "CLOSE" } else { "REOPEN" }, None, None, end_ms);
        self.get_event(id)
    }

    pub fn reset_event(&mut self, id: i64) -> R<Event> {
        let tx = self.conn.transaction().map_err(err)?;
        tx.execute("UPDATE records SET deleted=1 WHERE event_id=?1", [id]).map_err(err)?;
        tx.execute("UPDATE events SET start_ms=NULL, end_ms=NULL WHERE id=?1", [id]).map_err(err)?;
        tx.commit().map_err(err)?;
        self.journal(id, "RESET", None, None, None);
        self.get_event(id)
    }

    // ----- runners -----
    fn row_runner(r: &rusqlite::Row) -> rusqlite::Result<Runner> {
        Ok(Runner {
            id: r.get(0)?,
            event_id: r.get(1)?,
            bib: r.get(2)?,
            name: r.get(3)?,
            gender: r.get(4)?,
            category: r.get(5)?,
            phone: r.get(6)?,
            email: r.get(7)?,
            club: r.get(8)?,
            status: r.get(9)?,
        })
    }
    const RU_COLS: &'static str = "id,event_id,bib,name,gender,category,phone,email,club,status";

    pub fn list_runners(&self, event_id: i64) -> R<Vec<Runner>> {
        let mut st = self
            .conn
            .prepare(&format!(
                "SELECT {} FROM runners WHERE event_id=?1 ORDER BY CAST(bib AS INTEGER), bib",
                Self::RU_COLS
            ))
            .map_err(err)?;
        let rows = st.query_map([event_id], Self::row_runner).map_err(err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(err)
    }

    fn get_runner(&self, id: i64) -> R<Runner> {
        self.conn
            .query_row(&format!("SELECT {} FROM runners WHERE id=?1", Self::RU_COLS), [id], Self::row_runner)
            .map_err(err)
    }

    pub fn save_runner(&self, event_id: i64, i: &RunnerInput) -> R<Runner> {
        let r = clean_runner(i)?;
        let clash: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM runners WHERE event_id=?1 AND bib=?2 COLLATE NOCASE",
                params![event_id, r.bib],
                |x| x.get(0),
            )
            .optional()
            .map_err(err)?;
        if let Some(cid) = clash {
            if Some(cid) != i.id {
                return Err(format!("BIB {} is already used by another runner", r.bib));
            }
        }
        match i.id {
            Some(id) => {
                self.conn
                    .execute(
                        "UPDATE runners SET bib=?1,name=?2,gender=?3,category=?4,phone=?5,email=?6,club=?7,status=?8 WHERE id=?9 AND event_id=?10",
                        params![r.bib, r.name, r.gender, r.category, r.phone, r.email, r.club, r.status, id, event_id],
                    )
                    .map_err(err)?;
                self.get_runner(id)
            }
            None => {
                self.conn
                    .execute(
                        "INSERT INTO runners(event_id,bib,name,gender,category,phone,email,club,status,created_ms) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                        params![event_id, r.bib, r.name, r.gender, r.category, r.phone, r.email, r.club, r.status, now_ms()],
                    )
                    .map_err(err)?;
                self.get_runner(self.conn.last_insert_rowid())
            }
        }
    }

    pub fn set_runner_status(&self, id: i64, status: &str) -> R<Runner> {
        let st = clean_status(status);
        self.conn.execute("UPDATE runners SET status=?1 WHERE id=?2", params![st, id]).map_err(err)?;
        self.get_runner(id)
    }

    pub fn delete_runner(&self, id: i64) -> R<()> {
        self.conn.execute("DELETE FROM runners WHERE id=?1", [id]).map(|_| ()).map_err(err)
    }

    pub fn import_runners(&mut self, event_id: i64, list: &[RunnerInput], update_existing: bool) -> R<ImportResult> {
        let tx = self.conn.transaction().map_err(err)?;
        let (mut added, mut updated, mut skipped) = (0, 0, 0);
        for i in list {
            let Ok(r) = clean_runner(i) else {
                skipped += 1;
                continue;
            };
            let existing: Option<i64> = tx
                .query_row(
                    "SELECT id FROM runners WHERE event_id=?1 AND bib=?2 COLLATE NOCASE",
                    params![event_id, r.bib],
                    |x| x.get(0),
                )
                .optional()
                .map_err(err)?;
            match existing {
                Some(id) if update_existing => {
                    tx.execute(
                        "UPDATE runners SET name=?1,gender=?2,category=?3,phone=?4,email=?5,club=?6 WHERE id=?7",
                        params![r.name, r.gender, r.category, r.phone, r.email, r.club, id],
                    )
                    .map_err(err)?;
                    updated += 1;
                }
                Some(_) => skipped += 1,
                None => {
                    tx.execute(
                        "INSERT INTO runners(event_id,bib,name,gender,category,phone,email,club,status,created_ms) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'',?9)",
                        params![event_id, r.bib, r.name, r.gender, r.category, r.phone, r.email, r.club, now_ms()],
                    )
                    .map_err(err)?;
                    added += 1;
                }
            }
        }
        tx.commit().map_err(err)?;
        Ok(ImportResult { added, updated, skipped })
    }

    pub fn copy_runners(&mut self, from_event: i64, to_event: i64) -> R<ImportResult> {
        let list: Vec<RunnerInput> = self
            .list_runners(from_event)?
            .into_iter()
            .map(|r| RunnerInput {
                id: None,
                bib: r.bib,
                name: r.name,
                gender: r.gender,
                category: r.category,
                phone: r.phone,
                email: r.email,
                club: r.club,
                status: String::new(),
            })
            .collect();
        self.import_runners(to_event, &list, false)
    }

    // ----- finish records -----
    fn row_record(r: &rusqlite::Row) -> rusqlite::Result<Record> {
        Ok(Record {
            id: r.get(0)?,
            event_id: r.get(1)?,
            bib: r.get(2)?,
            ts_ms: r.get(3)?,
            created_ms: r.get(4)?,
            source: r.get(5)?,
        })
    }
    const RE_COLS: &'static str = "id,event_id,bib,ts_ms,created_ms,source";

    pub fn list_records(&self, event_id: i64) -> R<Vec<Record>> {
        let mut st = self
            .conn
            .prepare(&format!(
                "SELECT {} FROM records WHERE event_id=?1 AND deleted=0 ORDER BY ts_ms, id",
                Self::RE_COLS
            ))
            .map_err(err)?;
        let rows = st.query_map([event_id], Self::row_record).map_err(err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(err)
    }

    fn get_record(&self, id: i64) -> R<Record> {
        self.conn
            .query_row(&format!("SELECT {} FROM records WHERE id=?1", Self::RE_COLS), [id], Self::row_record)
            .map_err(err)
    }

    fn bib_taken(&self, event_id: i64, bib: &str, except: Option<i64>) -> R<bool> {
        let n: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM records WHERE event_id=?1 AND deleted=0 AND bib=?2 COLLATE NOCASE AND id<>?3",
                params![event_id, bib, except.unwrap_or(-1)],
                |r| r.get(0),
            )
            .map_err(err)?;
        Ok(n > 0)
    }

    pub fn add_record(&self, event_id: i64, bib: Option<String>, ts_ms: i64, source: &str) -> R<Record> {
        let ev = self.get_event(event_id)?;
        if ev.start_ms.is_none() {
            return Err("NOT_STARTED".into());
        }
        let bib = norm_bib(bib);
        if let Some(b) = &bib {
            if self.bib_taken(event_id, b, None)? {
                return Err("DUPLICATE".into());
            }
        }
        self.conn
            .execute(
                "INSERT INTO records(event_id,bib,ts_ms,created_ms,source) VALUES(?1,?2,?3,?4,?5)",
                params![event_id, bib, ts_ms, now_ms(), source],
            )
            .map_err(err)?;
        let id = self.conn.last_insert_rowid();
        self.journal(event_id, "FINISH", Some(id), bib.as_deref(), Some(ts_ms));
        self.get_record(id)
    }

    pub fn update_record(&self, id: i64, bib: Option<String>, ts_ms: i64) -> R<Record> {
        let rec = self.get_record(id)?;
        let bib = norm_bib(bib);
        if let Some(b) = &bib {
            if self.bib_taken(rec.event_id, b, Some(id))? {
                return Err("DUPLICATE".into());
            }
        }
        self.conn
            .execute("UPDATE records SET bib=?1, ts_ms=?2 WHERE id=?3", params![bib, ts_ms, id])
            .map_err(err)?;
        self.journal(rec.event_id, "EDIT", Some(id), bib.as_deref(), Some(ts_ms));
        self.get_record(id)
    }

    pub fn delete_record(&self, id: i64) -> R<()> {
        let rec = self.get_record(id)?;
        self.conn.execute("UPDATE records SET deleted=1 WHERE id=?1", [id]).map_err(err)?;
        self.journal(rec.event_id, "DELETE", Some(id), rec.bib.as_deref(), Some(rec.ts_ms));
        Ok(())
    }

    pub fn restore_record(&self, id: i64) -> R<Record> {
        let rec = self.get_record(id)?;
        if let Some(b) = &rec.bib {
            if self.bib_taken(rec.event_id, b, Some(id))? {
                return Err("DUPLICATE".into());
            }
        }
        self.conn.execute("UPDATE records SET deleted=0 WHERE id=?1", [id]).map_err(err)?;
        self.journal(rec.event_id, "RESTORE", Some(id), rec.bib.as_deref(), Some(rec.ts_ms));
        Ok(rec)
    }

    // ----- journal (plain CSV, append-only) -----
    fn journal(&self, event_id: i64, action: &str, rec: Option<i64>, bib: Option<&str>, ts: Option<i64>) {
        let path = self.dir.join(JOURNAL_DIR).join(format!("event-{event_id}.csv"));
        let new = !path.exists();
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) {
            if new {
                let _ = writeln!(f, "logged_at,action,record_id,bib,timestamp_ms,timestamp_local");
            }
            let local = ts
                .and_then(|t| chrono::DateTime::from_timestamp_millis(t))
                .map(|d| d.with_timezone(&Local).format("%Y-%m-%d %H:%M:%S%.3f").to_string())
                .unwrap_or_default();
            let _ = writeln!(
                f,
                "{},{},{},\"{}\",{},{}",
                Local::now().format("%Y-%m-%d %H:%M:%S%.3f"),
                action,
                rec.map(|r| r.to_string()).unwrap_or_default(),
                bib.unwrap_or("").replace('"', "\"\""),
                ts.map(|t| t.to_string()).unwrap_or_default(),
                local
            );
            let _ = f.sync_data();
        }
    }

    // ----- backups -----
    pub fn backup(&self, label: &str) -> R<BackupInfo> {
        let dir = self.dir.join(BACKUP_DIR);
        fs::create_dir_all(&dir).map_err(err)?;
        let name = format!("racetime-{}-{}.db", Local::now().format("%Y%m%d-%H%M%S"), label);
        let path = dir.join(&name);
        if path.exists() {
            let _ = fs::remove_file(&path);
        }
        self.conn
            .execute("VACUUM INTO ?1", [path.to_string_lossy().to_string()])
            .map_err(err)?;
        prune_backups(&dir);
        let meta = fs::metadata(&path).map_err(err)?;
        Ok(BackupInfo {
            name,
            path: path.to_string_lossy().to_string(),
            size: meta.len(),
            modified_ms: now_ms(),
        })
    }

    /// Writes a consistent copy of the database to `target` (used when moving the data folder).
    pub fn copy_to(&self, target: &Path) -> R<()> {
        self.conn
            .execute("VACUUM INTO ?1", [target.to_string_lossy().to_string()])
            .map(|_| ())
            .map_err(err)
    }
}

pub fn list_backups(dir: &Path) -> Vec<BackupInfo> {
    let mut v: Vec<BackupInfo> = fs::read_dir(dir.join(BACKUP_DIR))
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter(|e| e.file_name().to_string_lossy().ends_with(".db"))
                .filter_map(|e| {
                    let m = e.metadata().ok()?;
                    let modified_ms = m
                        .modified()
                        .ok()?
                        .duration_since(std::time::UNIX_EPOCH)
                        .ok()?
                        .as_millis() as i64;
                    Some(BackupInfo {
                        name: e.file_name().to_string_lossy().to_string(),
                        path: e.path().to_string_lossy().to_string(),
                        size: m.len(),
                        modified_ms,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    v.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    v
}

fn prune_backups(dir: &Path) {
    let all = list_backups(dir.parent().unwrap_or(dir));
    for b in all.iter().skip(MAX_BACKUPS) {
        let _ = fs::remove_file(&b.path);
    }
}

/// Checks that a file is a valid RaceTime database before restoring it.
pub fn validate_db(path: &Path) -> R<()> {
    let c = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|_| "Not a valid database file".to_string())?;
    c.query_row("SELECT COUNT(*) FROM events", [], |r| r.get::<_, i64>(0))
        .map_err(|_| "This file is not a RaceTime backup".to_string())?;
    c.query_row("SELECT COUNT(*) FROM records", [], |r| r.get::<_, i64>(0))
        .map_err(|_| "This file is not a RaceTime backup".to_string())?;
    Ok(())
}

// ---------- helpers ----------

fn sane_dist(d: f64) -> f64 {
    if d.is_finite() && d > 0.0 { d } else { 10.0 }
}

fn norm_bib(b: Option<String>) -> Option<String> {
    b.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

pub fn clean_gender(g: &str) -> String {
    match g.trim().to_lowercase().as_str() {
        "f" | "female" | "woman" | "w" | "মহিলা" | "নারী" => "Female".into(),
        "o" | "other" => "Other".into(),
        _ => "Male".into(),
    }
}

fn clean_status(s: &str) -> String {
    match s.trim().to_uppercase().as_str() {
        "DNF" => "DNF".into(),
        "DNS" => "DNS".into(),
        "DQ" => "DQ".into(),
        _ => String::new(),
    }
}

fn clean_runner(i: &RunnerInput) -> R<RunnerInput> {
    let bib = i.bib.trim().to_string();
    let name = i.name.trim().to_string();
    if bib.is_empty() {
        return Err("BIB is required".into());
    }
    if name.is_empty() {
        return Err("Name is required".into());
    }
    Ok(RunnerInput {
        id: i.id,
        bib,
        name,
        gender: clean_gender(&i.gender),
        category: i.category.trim().to_string(),
        phone: i.phone.trim().to_string(),
        email: i.email.trim().to_string(),
        club: i.club.trim().to_string(),
        status: clean_status(&i.status),
    })
}
