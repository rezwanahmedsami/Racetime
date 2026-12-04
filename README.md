# RaceTime — offline marathon timing

A desktop app for timing a marathon on an ordinary laptop with no special hardware.
One person calls out BIB numbers at the finish line and another types them in. RaceTime
records each finish time instantly and builds live leaderboards, PDF results and CSV exports.

Built with **Tauri 2** (Rust) and **Next.js** (static export). It runs on **Windows 10/11** (the main target) and **macOS**.
All data stays on the computer, and no internet connection is needed.

---

## Video walkthrough

A full race day, from creating the marathon to exporting results (about 3½ minutes, captioned, no sound).

[![Watch the RaceTime walkthrough](docs/walkthrough-preview.jpg)](docs/racetime-walkthrough.mp4)

*Recorded from the app's interface with sample data and a demo backend.*

---

## Race-day workflow

1. **Marathons → New marathon.** Enter the name, date, location, distance (km) and organizer.
   Each marathon keeps its own runners and results, so the app can be reused for future races.
2. **Runners.** Import a CSV (columns `bib,name,gender` plus optional `category,phone,email,club`)
   or add runners one by one. `samples/runners-sample.csv` is a 300-runner example.
3. **Race Control → START RACE** at the gun. The time is captured on the click, and the confirm dialog
   doesn't add any delay. If needed, *Adjust start* fixes the start time later; every finish time is recalculated.
4. **Finish Line.** Type the BIB and press **Enter**. The time is saved instantly and a big green,
   amber or red card confirms the runner's name, position and time.
   - **Unknown BIB:** the time is still saved. The name appears automatically once that BIB is added as a runner.
   - **Duplicate BIB:** blocked, and the existing finish is shown.
   - **Group arrivals:** press **F2** as each runner crosses, then type their BIBs in order.
     Each BIB fills the oldest waiting time.
   - **Ctrl+Z** undoes the last entry (it can be restored). Click any row to correct a BIB or time.
5. **Open TV display** shows a full-screen leaderboard (F11) on a second screen or projector.
6. **Results** shows Overall, Male, Female and category rankings, and lets you **Export**:
   - PDF: overall, male & female, or a complete report (overall, gender, categories, DNF/DQ)
   - CSV for Excel
   - Print / Save as PDF, which supports Bangla names
7. **Race Control → Close race** when finished. Results are final, but the race can be re-opened.

Keyboard: `Ctrl+1…6` switches pages · `Enter` saves · `Esc` clears · `F2` marks a time · `Ctrl+Z` undoes.

## Data safety

- Data lives in a local SQLite database (WAL mode, `synchronous=FULL`). Every entry is on disk
  the moment it is shown.
- **Default folder:** `C:\Users\<you>\AppData\Local\com.racetime.desktop\data` on Windows
  (`~/Library/Application Support/com.racetime.desktop/data` on macOS).
  **Settings & Data → Change folder…** moves the data to any folder (for example `D:\RaceTime` or a USB stick).
- Automatic backups are taken on app start, race start, race close, every 3 minutes while timing, before any
  reset, delete or restore, and on exit. The latest 80 are kept, and any of them can be restored from Settings.
- A plain-text **journal** (`journal/event-N.csv`) logs every start and finish entry with millisecond times,
  as a last-resort record.
- Finish records are never hard-deleted.

## Installing (for organizers)

Download the installer from the GitHub Release and double-click it:

- **Windows:** `RaceTime_1.0.0_x64-setup.exe`. It installs for the current user with no admin rights and
  includes the WebView2 runtime, so it works **offline** (`webviewInstallMode: offlineInstaller`).
- **macOS:** `RaceTime_1.0.0_aarch64.dmg` (Apple Silicon) or `_x64.dmg` (Intel).

## Building

Requirements (see https://v2.tauri.app/start/prerequisites/): Node.js LTS and Rust (stable).
On Windows, also install the MSVC "Desktop development with C++" build tools.

```bash
npm install
npm run app:dev      # run in development
npm run app:build    # build installers for the current OS
```

**Releases:** push a version tag and GitHub Actions (`.github/workflows/release.yml`) builds the
Windows `.exe`/`.msi` and both macOS `.dmg` files and attaches them to the release.

```bash
git tag v1.0.0
git push origin v1.0.0
```

Publishing a release with a new `v*.*.*` tag on the GitHub Releases page does the same.

The installers are not code-signed. Windows SmartScreen shows a warning (*More info → Run anyway*),
and macOS needs *System Settings → Privacy & Security → Open Anyway* the first time.

## Project layout

```
src/                      Next.js UI (static export → out/)
  components/pages/       Race Control, Finish Line, Runners, Results, Marathons, Settings
  components/LiveDisplay  TV leaderboard window
  lib/results.ts          ranking, gender/category positions, time formatting
  lib/exporter.ts         PDF (jsPDF) and CSV export
src-tauri/src/store.rs    SQLite storage, journal, backups
src-tauri/src/lib.rs      Tauri commands, data-folder settings, auto-backup thread
```

## Developer

Developed by **Rezwan Ahmed Sami**.

## License

[MIT](LICENSE)
