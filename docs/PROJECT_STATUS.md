# Project Status

_Last updated: 16 December 2026. Current phase: **Phase 1**, working through the authorised
priorities P1–P6. **P1 (your own pet from photos)** is built and passes the automated tests in the
Linux development container. The Windows CI run for this version and the manual check on a real
Windows PC are still pending._

## Verified Complete

**Automated verification only** (details in [TESTING.md](TESTING.md)). Nothing below has been
checked by hand on a real Windows PC yet.

- Phase 0 design: **approved** on 3 December 2026.
- **1A foundation** (verified on Linux and on the GitHub Actions Windows runner, run
  48264944078): pet window, transparency pixel check, drag/resize/opacity, persistence, tray,
  recovery shortcut, click-through, renderer isolation and IPC validation.
- **P1, Linux container, 16 December 2026:**
  - Typecheck; 84/84 unit tests; 34/34 worker tests with the hash-locked packages and the real
    BiRefNet model; build; 8/8 UI tests.
  - End-to-end in the running app: create a pet, add a synthetic photo, real background removal,
    duplicate refused, the user's file unchanged, cut-out checked pixel by pixel, a hand edit
    saved and applied, simulated breathing chosen, the pet shown in a transparent desktop window
    and labelled "Photo with simulated motion", and deletion removing the app's copies only.
  - The bundled runtime (CPython 3.13.18, hash-locked wheels, model), built by
    `prepare-runtime.mjs`, passed its smoke test, also from inside a packaged Linux build.

## In Progress

- **Windows CI for 0.2.0:** builds the Windows runtime, runs all UI tests on Windows with it,
  builds the installer (with the runtime), smoke-tests the runtime inside the packaged app and
  writes `SHA256SUMS.txt`. Results will be recorded in TESTING.md.
- **Manual Windows checklist** W1–W32 in [TESTING.md](TESTING.md) (W21–W32 are new for P1):
  needs you, on your PC, using the installer artifact.

## Pending

In the authorised order:

- **P2 Realistic animation:** video upload and trimming, processing into animations (the worker
  side exists and is tested), animation imports (frames, sprite sheets, GIF/WebP/APNG, WebM with
  transparency), Animation Studio, and assigning animations to behaviours.
- **P3 Desktop interactions:** behaviour engine (idle/walk/sit/sleep with personality and
  routines), mouse interactions, the extended right-click menu, multiple-pet limits.
- **P4 Desktop wallpaper:** Desktop Only mode and interactive live wallpaper (Windows-native,
  isolated, with Restore Original Wallpaper).
- **P5 Companion features:** optional AI chat (secure key storage, explicit consent), optional AI
  animation generation, reminders and productivity, sounds, optional pet care.
- **P6 Production quality:** import/export and backup, diagnostics, performance presets,
  TROUBLESHOOTING.md, portable build if practical, final PR.

## Blocked

- **Windows-only behaviour** that CI can't show needs the manual checklist: real clicks passing
  through to desktop icons, the tray, DPI scaling, several monitors, start with Windows, the
  installer dialogs, SmartScreen, and real background-removal speed on your PC.
- **Openly licensed full-body animal videos** for P2 tests: most media hosts are unreachable from
  this development environment. If Wikimedia Commons stays blocked, P2 tests will use synthetic
  clips (clearly labelled), as the worker tests already do.

## Manual Verification Required

All of W1–W32 in [TESTING.md](TESTING.md). In particular for P1: background-removal quality on
your own photos (W23), speed on your PC (W26), HEIC (W22), and that deleting a pet keeps your
original photo (W29).

## Known Limitations

- **Photo pets don't walk.** Their movement is simulated (breathing, small sways) and labelled as
  such. Real movement needs videos (P2).
- **Installer size:** several hundred MB, mainly the 224 MB model plus ONNX Runtime and OpenCV.
  The exact size is in the Windows CI summary.
- **Background removal speed** depends on the processor. In this development container (shared,
  slow CPU) one 640 × 480 photo took 13.8 s plus 4.1 s to load the model; Windows numbers come
  from CI and your PC.
- **HEIC** needs Microsoft's HEIF Image Extensions on Windows (pillow-heif is GPL-licensed in its
  binary form, so it isn't bundled).
- **Linux** (development only): clicks on the transparent area around the pet don't pass
  through, because Electron can only forward mouse events on Windows and macOS.
- Under Xvfb (no compositor), the transparency of the pet window on a real desktop can't be
  photographed. The tests check the window's own pixels instead.
- **Desktop only mode** is P4. It is shown but disabled.
- **Start with Windows** works only in the installed app.
- **The installer is not code-signed**, so SmartScreen will warn. Signing needs a paid
  certificate (your approval required).

## Continuation Point

If this session ends, continue with: (1) record the Windows CI result for 0.2.0 in TESTING.md and
here; (2) start **P2**: video import UI (upload, trim, choose the subject), wire
`process_video`/`import_*` through `ProcessingService`, Range support in the asset protocol for
video previews, the Animation Studio page, and behaviour assignment.
