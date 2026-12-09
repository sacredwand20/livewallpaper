# Testing

Automated results and manual Windows checks are kept separate. A feature counts as verified
on Windows only once the manual checklist below has been run on a real Windows PC.

## How to run

```bash
npm test                      # unit tests (Vitest)
npm run typecheck
npm run build
npm run test:e2e              # UI tests: launches the real Electron app (Playwright)
```

On Linux without a display, run the UI tests with
`xvfb-run -a -s "-screen 0 1920x1080x24" npm run test:e2e`. Each UI test uses a fresh temporary
data folder (`MYPET_DATA_DIR`), so it never touches your real pets. On a failure, the app's
log is attached to the Playwright report.

## Automated test suites

### Unit tests (Vitest), 60 tests

| File | Covers |
|---|---|
| `packages/desktop-overlay/src/geometry.test.ts` | Pet and window size from image and scale (aspect clamps, extremes), feet-anchored placement on the work area, clamping, normalised anchor round-trips, resize keeps the feet, dragging clamped above the taskbar, display re-identification when monitors change or are unplugged, scale steps |
| `packages/desktop-overlay/src/hit-test.test.ts` | Alpha mask (threshold, downsampling keeps 1-px details clickable, bad input), image placement inside the window, window point → pet hit test, PNG header reader (valid, non-PNG, zero, oversized, truncated) |
| `packages/database/src/database.test.ts` | Migration from empty, idempotence, backup before upgrade (existing rows kept), rollback of a failing migration, refusal of a newer schema, default and persisted settings across connections, recovery from corrupt or partly invalid stored settings, rejection of invalid patches, one active pet at a time, name and key constraints, placement defaults and clamping, cascade delete |
| `apps/desktop/src/main/main-utils.test.ts` | Data folder resolution (Windows LOCALAPPDATA, fallback, override), every data subfolder inside the root, sample-pet folder location, and the asset URL guard against 19 hostile URLs (traversal, encoded separators, backslashes, drive letters, NUL, hidden files, wrong types, unknown hosts, `__proto__`, credentials, ports, other schemes) |

### UI tests (Playwright driving Electron), 7 tests, `apps/desktop/e2e/app.spec.ts`

| Test | What it checks in the running app |
|---|---|
| First run | Home page loads; **Create My Pet** is disabled and labelled "Coming in the next update (milestone 1B)"; the sample pet is offered; the database and Chromium profile are created inside the chosen data folder; no pet window until one is chosen |
| Sample pet appears | Clicking **Try the sample pet** opens a pet window that is always on top, 192 px tall (180 + margin), with its bottom edge exactly on the work area's bottom and its centre at 82 % across; the page background is transparent; in the window's rendered pixels the corner alpha is 0 and the pet's alpha is above 200 |
| Persistence across restarts | Turning off "keep on top" and setting size 150 % resize the window live (282 px); a moved window's position is saved through the real drag IPC; after restarting, position, size and "keep on top" are restored; **Reset position** puts the pet back in the corner and keeps its size |
| Ctrl + scroll | Scrolling without Ctrl does nothing; with Ctrl it grows 10 % (210 px), keeping the feet in place |
| Closing the main window | App and pet keep running; opening the app again recreates the window |
| Hide / click-through | **Show on desktop** off closes the pet window and on brings it back; in click-through mode Ctrl + scroll is ignored and the mode is saved |
| Renderer isolation | No `require` or `process` in either page; the pet page has no app API; invalid IPC input is rejected (bad enum, unknown key, non-UUID id, scale 50); the asset protocol serves the sample image but refuses `pet.json`, encoded traversal and unknown roots; navigating to an external site is blocked |

## Latest results

### Milestone 1A, 3 December 2026, Linux container (automated only)

Environment: Ubuntu container, Node 22.23, Electron 45.6.0, Xvfb 1920×1080, running as root
(so the UI tests pass `--no-sandbox`).

| Check | Result |
|---|---|
| `npm run typecheck` (4 projects) | Pass |
| `npm test` | **60 / 60 passed** |
| `npm run build` | Pass |
| `npm run test:e2e` | **7 / 7 passed** |
| Packaged build (`electron-builder --linux dir`) launches, creates its database, and includes only the Linux x64 SQLite binary | Pass (checked by hand from the command line) |
| Packaged app makes no outbound network connections at start-up | Pass after the fix (watched through this environment's egress proxy; before the fix it contacted Google's spell-check CDN) |

Bugs found by these tests and fixed during 1A:

- The navigation guard failed **open** when the dev-server URL variable was set but empty.
  It now fails closed, and only localhost dev URLs are accepted.
- The pet window's title was being replaced by the page title.
- Chromium downloaded spell-check dictionaries from the internet at start-up.

### Windows (GitHub Actions `windows-latest`)

The `Windows build` workflow runs the same typecheck, unit tests and UI tests on Windows, then
builds the installer.

**Milestone 1A, 9 December 2026:** commit `d7cff0b`,
[run 48264944078](https://github.com/sacredwand20/livewallpaper/actions/runs/48264944078),
Microsoft Windows Server 2025 runner, Node 22.23.5, Electron 45.6.0. The job took 3 min 19 s.

| Check | Result |
|---|---|
| `npm ci`, typecheck, build | Pass |
| Unit tests | **60 / 60 passed** |
| UI tests (Electron on a real Windows desktop session, with DWM compositing and per-pixel hit-testing enabled) | **7 / 7 passed**. This includes the pixel check: the pet window's corner alpha is 0 and the pet's alpha is above 200 |
| NSIS installer | Built: `MyPetDesktop-Setup-0.1.0-x64.exe` (per-user, `oneClick=false`, unsigned). Artifact `MyPetDesktop-Windows-x64-d7cff0b…` is 123.5 MB zipped and kept until 23 December 2026 |

The same commit's Linux run ([48264944141](https://github.com/sacredwand20/livewallpaper/actions/runs/48264944141)) also passed all steps.

What CI can't show: the runner is a Windows Server session driven by synthetic input. Real
mouse clicks passing through to desktop icons, the tray, display scaling, several monitors,
start with Windows, and the installer and uninstaller dialogs still need the manual checklist
below.

## Manual Windows checklist (milestone 1A)

Run this on a real Windows 10 or 11 PC with the installer from GitHub Actions. Nothing here
can be checked in the Linux container. Record the result, Windows version, display scaling
and number of monitors.

| # | Step | Expected |
|---|---|---|
| W1 | Run the installer (not as administrator) | Installs per-user without an admin prompt; SmartScreen may warn because it is unsigned; Start menu and desktop shortcuts created |
| W2 | Open the app | Window opens with the cream theme; no console windows |
| W3 | Home → **Try the sample pet** | The cat appears bottom-right, resting on the taskbar edge. **No rectangle, border, shadow or black box around it** |
| W4 | Click the desktop right next to the cat (on its transparent area) | The click reaches the desktop or the window underneath, and icons there can be selected |
| W5 | Drag the cat around, including onto a second monitor if you have one | Follows the mouse smoothly; can't go below the taskbar or off-screen |
| W6 | Hold Ctrl and scroll over the cat | Grows and shrinks; the feet stay put |
| W7 | Right-click the cat | Native menu: bigger/smaller/normal size, click-through, keep on top, reset position, hide, open, settings, quit |
| W8 | Settings → Opacity 50 % | The cat becomes see-through |
| W9 | Turn on **Let clicks pass through pet** | Clicks on the cat itself now reach the window underneath; the cat can't be dragged |
| W10 | Press **Ctrl + Alt + Shift + P** | Click-through turns off, the cat is visible and back in the corner, and the app window opens |
| W11 | Turn off **Keep pet on top**, then open a maximised window | The window covers the cat |
| W12 | Close the main window | A one-time notification says the app is still running; the cat stays; the paw icon is in the tray (it may be in the overflow ^ area) |
| W13 | Tray icon → menu | Open, show/hide pet, click-through, keep on top, bring back, settings, help, quit all work |
| W14 | Quit, then start the app again | The cat comes back at the same place, size and opacity |
| W15 | Set display scaling to 150 % (or use a mixed-DPI setup), restart the app | The cat is sharp, correctly sized and inside the screen |
| W16 | Unplug or disable the monitor the cat is on | The cat moves to the main display |
| W17 | Settings → **Start with Windows** on, then sign out and back in | The app starts; with **Start quietly** on, only the cat appears |
| W18 | Show desktop (Win + D) | Note what happens to the cat (behaviour to be decided in 1D) |
| W19 | Task Manager | Note idle CPU and memory with the cat showing (for the 1E performance report) |
| W20 | Uninstall from Settings → Apps | Asks whether to delete your pets and settings; **No** keeps `%LOCALAPPDATA%\MyPetDesktop` |
