# Testing

Automated results and manual Windows checks are kept separate. A feature counts as verified
on Windows only once the manual checklist below has been run on a real Windows PC.

## How to run

```bash
npm test                      # unit tests (Vitest)
npm run typecheck
npm run build
npm run test:e2e              # UI tests: launches the real Electron app (Playwright)

# Python worker (from services/worker), hash-locked dependencies:
python -m pip install --require-hashes --only-binary=:all: --no-deps -r requirements.lock
python -m pip install pytest==9.1.1
python -m pytest -q

# The background removal model, downloaded once and SHA-256 checked (needed by the real-model
# worker tests and the "Create My Pet" UI test; both are skipped without it):
node apps/desktop/scripts/prepare-runtime.mjs --model-only

# The bundled runtime exactly as the installer ships it, with a smoke test:
node apps/desktop/scripts/prepare-runtime.mjs
```

On Linux without a display, run the UI tests with
`xvfb-run -a -s "-screen 0 1920x1080x24" npm run test:e2e`. Each UI test uses a fresh temporary
data folder (`MYPET_DATA_DIR`), so it never touches your real pets. On a failure, the app's
log is attached to the Playwright report.

## Automated test suites

### Unit tests (Vitest), 84 tests

| File | Tests | Covers |
|---|---|---|
| `packages/desktop-overlay/src/geometry.test.ts` | 12 | Pet and window size from image and scale (aspect clamps, extremes), feet-anchored placement on the work area, clamping, normalised anchor round-trips, resize keeps the feet, dragging clamped above the taskbar, display re-identification when monitors change or are unplugged, scale steps |
| `packages/desktop-overlay/src/hit-test.test.ts` | 10 | Alpha mask (threshold, downsampling keeps 1-px details clickable, bad input), image placement inside the window, window point → pet hit test, PNG header reader |
| `packages/desktop-overlay/src/model.test.ts` | 5 | The model box shared by all of a pet's poses (feet on one ground line), stage size rounding and cap, behaviour fallbacks that only use the same pet's artwork |
| `packages/database/src/database.test.ts` | 18 | Migrations v1→v2, idempotence, backup before upgrade, rollback of a failing migration, refusal of a newer schema, settings persistence and recovery, several active pets, hiding, profile edits, media/pose/animation repositories, behaviour assignment refuses another pet's artwork, clean-up triggers, cascade delete |
| `apps/desktop/src/main/main-utils.test.ts` | 26 | Data folder resolution, data subfolders, sample-pet folder, the asset URL guard against 19 hostile URLs, and log redaction of the home folder (account name) |
| `apps/desktop/src/main/worker/worker-client.test.ts` | 13 | Worker client against a fake worker: start on demand, serial jobs, progress, errors, cancel then kill after a grace period, crash recovery and restart, late exit events from a replaced process, idle shutdown, environment allowlist, home-folder redaction in messages; plus the **real Python worker** answering `hello` and refusing a path outside the data folder |

### Worker tests (pytest), 34 tests, `services/worker/tests`

| File | Tests | Covers |
|---|---|---|
| `test_images.py` | 6 | Format sniffing by magic bytes, EXIF rotation, existing transparency, decompression-bomb and size limits, corrupt files, atomic PNG writes |
| `test_matting.py` | 5 | Region detection and keeping one of two animals with its soft fur fringe, edge shift and softness, foreground colour estimation removes background colour from edges, trimming |
| `test_animation.py` | 6 | Subject tracking (with and without a hint), temporal smoothing, stabilisation (feet and scale locked, timestamp-aware), loop detection and cross-fade |
| `test_video.py` | 7 | Video sniffing, probing, frame extraction (exclusive end, sampling rate), thumbnails, the full `process_video` pipeline on a synthetic clip, too-long videos refused |
| `test_server.py` | 10 | Protocol: ready/hello, unknown ops and bad lines, paths outside the data folder refused, missing model message, cancel, transparent PNGs skip the model, compose after a mask edit (and refusing an empty result), the selected-animal mask the editor starts from; **with the real model**: background removal of the synthetic photo matches the known cat shape (IoU > 0.85), and a blank photo reports "no pet found" |

The synthetic test photo is the licensed sample cat pasted onto a generated background; no
personal media is used anywhere in the tests.

### UI tests (Playwright driving Electron), 8 tests

`apps/desktop/e2e/app.spec.ts`:

| Test | What it checks in the running app |
|---|---|
| First run | Home page loads; **Create My Pet** is available; the sample pet is offered; the database and Chromium profile are created inside the chosen data folder; no pet window until one is chosen |
| Sample pet appears | Clicking **Try the sample pet** opens a pet window that is always on top, 192 px tall (180 + margin), with its bottom edge exactly on the work area's bottom and its centre at 82 % across; the page background is transparent; in the window's rendered pixels the corner alpha is 0 and the pet's alpha is above 200 |
| Persistence across restarts | Turning off "keep on top" and setting size 150 % resize the window live (282 px); a moved window's position is saved through the real drag IPC; after restarting, position, size and "keep on top" are restored; **Reset position** puts the pet back in the corner and keeps its size |
| Ctrl + scroll | Scrolling without Ctrl does nothing; with Ctrl it grows 10 % (210 px), keeping the feet in place |
| Closing the main window | App and pet keep running; opening the app again recreates the window |
| Hide / click-through | **Show pets on desktop** off closes the pet window and on brings it back; in click-through mode Ctrl + scroll is ignored and the mode is saved |
| Renderer isolation | No `require` or `process` in either page; the pet page has no app API; invalid IPC input is rejected; the asset protocol serves the sample image but refuses `pet.json`, encoded traversal and unknown roots; navigating to an external site is blocked |

`apps/desktop/e2e/create-pet.spec.ts` (needs the model; skipped without it):

| Test | What it checks |
|---|---|
| Create My Pet, end to end | Profile form → the engine status says processing is local → a synthetic photo is added (a second copy is refused as a duplicate) → the **real worker and model** remove the background → the user's file is unchanged and the app's copy in `originals/` has the same SHA-256 → the cut-out is about 402 × 300 with a transparent corner and an opaque cat → the review page → the hand-editing brush erases part of the cat, and after **Save changes** the cut-out is narrower → gentle breathing is chosen → the pet appears in a transparent desktop window, labelled "Photo with simulated motion" → deleting the pet removes its window and folder while the user's photo stays |

## Latest results

### P1 (personalised photo pet), 16 December 2026, Linux container (automated only)

Environment: Ubuntu container, Node 22, Electron 45.6.0, Python 3.13.18, Xvfb 1920×1080, as root.

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm test` | **84 / 84 passed** |
| Worker tests with the hash-locked packages (`requirements.lock`) and the real model | **34 / 34 passed** |
| `npm run build` | Pass |
| `npm run test:e2e` | **8 / 8 passed**, including the end-to-end "Create My Pet" test (about 30–40 s) |
| `prepare-runtime.mjs` (Linux x64 runtime): every download's SHA-256 checked, wheels installed with `--require-hashes`, then the bundled worker removed the background from the synthetic photo | Pass. Cut-out 407 × 307 in 18.4 s, including model verification and loading, on this container's slow shared CPU |
| Packaged Linux build (`electron-builder --dir`) contains `python/`, `worker/`, `models/` and `runtime-manifest.json`; the runtime smoke test run against `dist/linux-unpacked/resources` | Pass (27.7 s in this container) |

Measured in this development container only (4 CPU threads, shared): model load 4.1 s, one
640 × 480 photo 13.8 s. These are **not** Windows numbers. Windows timings come from the CI
smoke test (see the run summary) and from your PC (checklist W26).

Bugs found and fixed while building P1: a killed worker's late exit event failed the next job;
video sampling jitter made stabilisation shake; the editor started from both animals when only
one was selected; a hard (0 %) brush painted nothing; floating-point rounding made the window
1 px too tall; the worker's pinned versions (`numpy` 2.5.3 with OpenCV 4.12, and a Pillow
version that isn't on PyPI) were inconsistent and are now hash-locked and tested together.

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

## Manual Windows checklist

Run this on a real Windows 10 or 11 PC with the installer from GitHub Actions. Nothing here
can be checked in the Linux container, and passing CI on a Windows Server runner doesn't count
as passing these. Record the result, Windows version, display scaling, number of monitors and
the PC's processor.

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
| **P1: your own pet from photos** | | |
| W21 | Create My Pet → name your pet → add one of your own photos (JPG or PNG) by dragging it onto the drop area | Progress appears; within a minute or so the background is removed; no internet connection is needed (try with Wi-Fi off) |
| W22 | Add the same photo again, and a HEIC photo from a phone | Duplicate refused with a clear message; HEIC either works (with Microsoft's HEIF Image Extensions) or a clear explanation is shown |
| W23 | Check the cut-out on the light, dark and transparent backgrounds | Ears, whiskers, tail and paws are kept; little or no background left; no coloured halo |
| W24 | Edit → Edges: change softness and edge position; Touch up by hand: erase and restore, undo/redo, zoom with the wheel, hold Space to move; Save | Each change updates the cut-out; saved edits are kept after restarting the app |
| W25 | Edit → Crop on a photo with two animals or a small pet | Only the chosen part is used; with two animals, clicking one keeps or removes it |
| W26 | Note how long background removal takes for a typical phone photo, and Task Manager's CPU while it runs | For the performance report (CPU model and time) |
| W27 | Put the pet on the desktop with **Gentle breathing** | It breathes subtly; no box or border; idle CPU stays low (note it) |
| W28 | Put the sample cat and your pet on the desktop together; drag both | Both are independent; each remembers its own position and size |
| W29 | Delete your pet from its page | The pet, its window and `%LOCALAPPDATA%\MyPetDesktop\pets\<id>` are gone; **your original photo is still where it was** |
| W30 | Windows Security / SmartScreen when installing | Note any warning text. Do not turn protection off; use "More info → Run anyway" only if you trust the download (it is unsigned) |
| W31 | Look at `%LOCALAPPDATA%\MyPetDesktop\logs\main.log` | No photo file names or folder paths from outside the app's data folder |
| W32 | Check the installer's SHA-256 (`Get-FileHash`) against `SHA256SUMS.txt` in the artifact | They match |
