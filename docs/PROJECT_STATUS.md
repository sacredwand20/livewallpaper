# Project Status

_Last updated: 16 December 2026. Current phase: **Phase 1**, working through the authorised
priorities P1–P6. **P1 (your own pet from photos)** passes the automated tests on Linux and on
the Windows CI runner. **P2 (real movement from videos, Animation Studio)** passes the automated
tests in the Linux container and on the Windows CI runner. **P3 (a pet that lives on the
desktop)**, **P4 (Desktop Only mode, live wallpaper)** and the **P5 productivity, care and sound
features** pass the automated tests on both too. The **P5 AI companion chat** and **AI animation generation** (against stand-in
servers) pass them on both too. **P6 pet packages and backups** pass them on Linux. Nothing has been checked by hand on a real
Windows PC yet._

## Verified Complete

**Automated verification only** (details in [TESTING.md](TESTING.md)).

- Phase 0 design: **approved** on 3 December 2026.
- **1A foundation** (Linux and the Windows CI runner, run 48264944078): pet window, transparency
  pixel check, drag/resize/opacity, persistence, tray, recovery shortcut, click-through, renderer
  isolation and IPC validation.
- **P1, Linux container:** typecheck; unit tests; 34/34 worker tests with the hash-locked
  packages and the real BiRefNet model; the "Create My Pet" UI test end to end; the bundled
  runtime's smoke test, also inside a packaged Linux build.
- **P1, Windows CI runner** (commit `a0196ad`, run 49748765426): the Windows runtime built from
  checksummed downloads and hash-locked wheels; its smoke test passed (12.5 s); 8/8 UI tests on
  Windows with the bundled runtime ("Create My Pet" with the real model in 21.5 s); the unsigned
  installer built; the smoke test passed again inside the packaged app (12.8 s).
- **P2, Linux container:** 93/93 unit tests; 9/9 UI tests, including the Animation Studio test
  with the real worker and model and synthetic media: video import and previews, a clip turned
  into an animation, approval, behaviour assignment, imports (APNG, frame images, transparent
  WebM), desktop preview, trims, and deletion that keeps the user's files.
- **P2, Windows CI runner** (commit `7301c33`, run 49752641351): 9/9 UI tests on Windows with
  the bundled runtime, including the Animation Studio test (54.5 s); the unsigned installer built
  (370,678,399 bytes, SHA-256 in TESTING.md); the packaged smoke test passed (12.7 s).

- **P3, both platforms** (commits `004e23b`, `941b829`, `b52cd04`; Windows CI run 49791928987):
  behaviour engine, reactions, routines, away naps, pause on lock/sleep/tray, menus and tray for
  several pets, limit of 5, pet and activity settings, Home shows each pet's activity; installer
  `MyPetDesktop-Setup-0.3.0-x64.exe` built (SHA-256 in TESTING.md).
- **P4, Windows CI runner** (commit `4a0cc27`, run 49798629609): the desktop helper built from
  source and its smoke test passed (7/7 replies); **14/14 UI tests on Windows**, including Desktop
  Only (the pet window stays behind other windows and above the desktop) and the live wallpaper
  test (the wallpaper window becomes a child of the desktop's WorkerW/Progman layer, the original
  Windows wallpaper is saved, turning it off removes the window); 129 unit tests (1 skipped:
  Linux-only); installer built. Linux CI run 49798629465 passed.
- **P3/P4 additions** (commit `57d654b`, Windows CI run 49800973536, Linux 49800973702): daily
  routine per pet, quiet hours, favourite activities, pets greeting each other, **Duplicate pet**.
- **P5 reminders, focus timer, tasks, speech bubbles, optional pet care, sounds** (commit
  `1e754d5`, Windows CI run 49805687467): **17/17 UI tests on Windows**, 152 unit tests passed
  (1 skipped: Linux-only); installer `MyPetDesktop-Setup-0.3.0-x64.exe` built (370,857,476 bytes,
  SHA-256 `f23de0ccd5d8f72008351eb9c4954053d33d02cd14f01da5c543592c52d496d1`). Linux CI run
  49805687405 passed.

- **P5 AI companion chat** (commit `05dad9f`, Windows CI run 49808845838): 166 unit tests passed
  (1 skipped: Linux-only), **18/18 UI tests on Windows**, including the companion test against
  stand-in Ollama and Anthropic servers (no real provider contacted). Real providers: W73–W77.
- **P5 AI animation generation** (commit `a3938f7`, Windows CI run 49811223801): 173 unit tests
  passed (1 skipped), **19/19 UI tests on Windows**, including generation against a **stand-in**
  ComfyUI returning synthetic frames of the sample cat; installer
  `MyPetDesktop-Setup-0.3.0-x64.exe` built (372,309,950 bytes, SHA-256
  `2623e3a5f9bde036a82b6e73509d8a0ed007019f8691c962d786da62c9d46fd6`). No real AI model has been
  run: real generation is **Manual Verification Required** (W78–W81). Backups and pet files on real PCs (W82–W85), presets and real performance (W86–W87).

## In Progress

- **P6 pet packages, backup/restore, performance presets, diagnostic report**: Linux container
  187/187 unit tests and 19/19 UI tests (2 Windows-only skipped), including the backup test
  (export, import with duplicate check, backup, restore after a restart) and the performance test
  (presets reach the pet window, measured use, diagnostic report). Waiting for Windows CI.
  Manual checks W82–W88. Performance readings so far come from the Linux container only (TESTING).

- **Manual Windows checklist** W1–W88 in [TESTING.md](TESTING.md): needs you, on your PC, with
  the installer artifact.

## Pending

In the authorised order:

- **P6 remainder:** TROUBLESHOOTING.md, INSTALLATION_GUIDE and README review, requirements
  checklist, portable build if practical, version 0.4.0, final PR.

## Blocked

- **Windows-only behaviour** that CI can't show needs the manual checklist: real clicks passing
  through to desktop icons, the tray, DPI scaling, several monitors, start with Windows, the
  installer dialogs, SmartScreen, real processing speed on your PC, and which of your videos the
  built-in player can show (iPhone HEVC files depend on Windows' video codecs).
- **Openly licensed animal videos:** media hosts are unreachable from this environment, so the
  P2 tests use synthetic clips made from the licensed sample cat, labelled as such.

## Manual Verification Required

All of W1–W88 in [TESTING.md](TESTING.md). In particular: background-removal quality on your own
photos (W23) and videos (W33–W38), speed on your PC (W26, W36), HEIC (W22), and that deleting
pets and videos keeps your originals (W29, W41). AI animation generation with a real ComfyUI and
model (W78–W81). Backups and pet files on real PCs (W82–W85), presets and real performance (W86–W87).

## Known Limitations

- **Fullscreen apps and games** are detected on Windows only (through the desktop helper); pets and
  the live wallpaper pause while one is in front when **Hold still during full-screen apps and games** is on.
- **Live wallpaper** works on Windows only. It places a window inside the desktop's wallpaper
  layer (WorkerW/Progman), an undocumented but long-standing technique: the app checks the result,
  shows "Couldn't place" if it fails, and never falls back to a window over your apps. It is not
  a Windows wallpaper file; **Set as Windows wallpaper** (static pictures) and **Restore original**
  are separate, documented calls. Other platforms show a preview window only.
- **Photo pets don't walk.** Their movement is simulated (breathing, small sways) and labelled as
  such. Real movement comes from the user's own videos (Animation Studio), labelled "Real
  movement from video".
- **Making animations is slow on a CPU:** the background is removed from every frame on the
  computer. A 2-second clip at 12 fps is 24 frames. The studio shows the frame count before
  starting, and jobs can be cancelled.
- **Video preview in the clip dialog** uses Chromium's player. Files it can't play (for example
  MPEG-4 Part 2, AVI, or HEVC without Windows' codec) show the worker's preview images instead;
  the animation is still made from the full video by the worker.
- **Transparent WebM** is decoded by the app's built-in player (VP8/VP9 with alpha). Other
  transparent video formats aren't supported.
- **Frame images and transparent WebMs aren't kept** after importing, so a failed import of
  those has to be done again (animated images and sprite sheets can be retried).
- **Installer size:** the 0.2.0 artifact is 370.6 MB zipped, mainly the 224 MB model, ONNX
  Runtime and OpenCV.
- **HEIC** needs Microsoft's HEIF Image Extensions on Windows (pillow-heif is GPL-licensed in its
  binary form, so it isn't bundled).
- **Linux** (development only): clicks on the transparent area around the pet don't pass
  through, because Electron can only forward mouse events on Windows and macOS.
- Under Xvfb (no compositor), the transparency of the pet window on a real desktop can't be
  photographed. The tests check the window's own pixels instead.
- **Desktop only mode** (P4) works on Windows only, through the bundled desktop helper. It uses the
  documented SetWindowPos/SetWinEventHook APIs; the CI check runs on a Windows Server runner, so
  real-PC behaviour is a manual check (TESTING W53–W56).
- **Start with Windows** works only in the installed app.
- **AI companion:** talking by voice isn't available (speech recognition in Chromium needs an
  online service the app doesn't use); replies can be read aloud with installed voices. Online
  providers can't be used where the OS can't protect saved keys (Linux without a keyring).
  Replies from online providers are charged to your own account with them.
- **AI animation generation** needs ComfyUI, a model and an API-format workflow set up by the
  user; MyPet bundles and downloads none of them. Results depend entirely on that model and may not
  look like the pet, which is why they wait for approval. Only ComfyUI is supported.
- **The installer is not code-signed**, so SmartScreen will warn. Signing needs a paid
  certificate (your approval required).

## Continuation Point

If this session ends (prompt in [CONTINUATION_PROMPT.md](CONTINUATION_PROMPT.md)), check the Windows CI runs of
the AI companion and AI generation commits, then continue with P6.
