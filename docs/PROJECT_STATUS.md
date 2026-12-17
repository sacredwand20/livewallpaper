# Project Status

_Last updated: 17 December 2026. Version **0.4.0**. Phase 1 (all authorised priorities P1–P6) is
**built and passes the automated tests** in the Linux container and on the Windows CI runner (see
"Verified Complete" for exact runs). A pull request for review is the last step; nothing is merged
or publicly released. **Nothing has been checked by hand on a real Windows PC yet**: that is the
manual checklist W1–W90 in [TESTING.md](TESTING.md)._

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
  run: real generation is **Manual Verification Required** (W78–W81).

## In Progress

- **P6 on Windows CI:** pet packages, backup/restore, performance presets, diagnostic report,
  portable build. Linux container: 189/189 unit tests, 21 UI tests (19 run, 2 Windows-only
  skipped). The Windows CI backup UI test **failed** twice (runs 49948748786 and 49951295159): the
  second run showed the app's message, "This pet package is damaged or wasn't made by MyPet". Cause:
  on Windows, media files were recorded as `originals\<id>.wav`, which the package check refuses.
  Fixed (new files use `/`; export and import accept both), with a unit test. All other 20 UI tests
  passed on Windows in run 49951295159. Result of the fix: see "Continuation Point".
- **Manual Windows checklist** W1–W90 in [TESTING.md](TESTING.md): needs you, on your PC, with
  the installer artifact.

## Pending

- Optional items not built (see the requirements checklist below): virtual laser pointer and toys,
  activity history, additional sample pets and wallpapers from open media collections.

## Blocked

- **Windows-only behaviour** that CI can't show needs the manual checklist: real clicks passing
  through to desktop icons, the tray, DPI scaling, several monitors, start with Windows, the
  installer dialogs, SmartScreen, real processing speed on your PC, and which of your videos the
  built-in player can show (iPhone HEVC files depend on Windows' video codecs).
- **Openly licensed animal videos:** media hosts are unreachable from this environment, so the
  P2 tests use synthetic clips made from the licensed sample cat, labelled as such.

## Manual Verification Required

All of W1–W90 in [TESTING.md](TESTING.md). In particular: background-removal quality on your own
photos (W23) and videos (W33–W38), speed on your PC (W26, W36), HEIC (W22), and that deleting
pets and videos keeps your originals (W29, W41). AI animation generation with a real ComfyUI and
model (W78–W81). Backups and pet files on real PCs (W82–W85), presets and real performance (W86–W87), diagnostic report (W88), portable build (W89).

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
- **Installer size:** about 372 MB (0.3.0), mainly the 224 MB model, ONNX Runtime and OpenCV.
  The portable exe is of similar size and unpacks itself on every start, so it starts slower.
- **Portable build:** keeps its data next to the exe (the folder must be writable); Start with
  Windows is off there. It is unsigned like the installer.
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


## Requirements checklist (sections 1–41)

The authoritative per-section status against "MYPET DESKTOP: COMPLETE APPLICATION DEVELOPMENT AND
FINAL DELIVERY". **Verified Complete** means built and passing automated tests (Linux container and
Windows CI runner), never a real-PC check; every user-facing item also has a manual check in
TESTING.md. Labels: **VC** Verified Complete · **IP** In Progress · **P** Pending (not built) ·
**B** Blocked · **MV** Manual Verification Required · **KL** Known Limitation.

| § | Requirement | Status | Evidence / notes |
|---|---|---|---|
| 1–3 | Project information, authorisation, continue existing work | VC | One continuous branch from Phase 0; no restart |
| 4 | Primary objective: the user's real pet, not a generic one | VC, MV | Pets are built only from the user's own media; the sample cat is labelled. Look-alike quality on your photos: W23 |
| 5 | Approved stack | VC | Electron, React, TypeScript, Tailwind, SQLite, PixiJS, Python worker; ARCHITECTURE.md. No silent changes |
| 6 | Simple installation and 10-step flow | VC, MV | `create-pet.spec.ts` covers create → photo → cut-out → preview → activate; installer from CI. Real install: W1–W5 |
| 7 | Personalised pet creation (profile, several photos/videos, upgrade later) | VC | `create-pet.spec.ts`, `studio.spec.ts`; pet-service unit tests |
| 8 | Photo processing, local background removal, manual correction, HEIC | VC, KL | BiRefNet bundled (MIT), 34 worker tests; touch-up editor in UI test. HEIC needs Microsoft's HEIF extension (W22) |
| 9 | Photo-only companion (breathing, simulated movement labelled) | VC, KL | Photo pets don't walk; movement labelled as simulated |
| 10 | Realistic video-based animation | VC, MV | Animation Studio: trim, frames, background removal, stabilise, optimise. Synthetic clips in tests (B: open animal videos unreachable here); your videos: W33–W38 |
| 11 | Animation Studio (approve, assign, import APNG/frames/WebM, delete keeps originals) | VC | `studio.spec.ts` (Windows CI 19/19 at `a3938f7`) |
| 12 | Animation and behaviour engine | VC | behaviour unit tests, `behavior.spec.ts` |
| 13 | Natural autonomous behaviour (edges, idle, naps, away) | VC, MV | `behavior.spec.ts`; feel on a real desktop: W42–W52 |
| 14 | Personality and daily routines | VC | per-pet routine, quiet hours, favourites; unit + UI tests |
| 15 | Multiple pets (up to 5 at once, greetings, duplicate) | VC | `multi-pet` coverage in behaviour UI test; Windows CI 49800973536 |
| 16 | Windows desktop integration (Desktop Only, click-through, monitors, DPI, full-screen hold) | VC, MV | `windows-desktop.spec.ts` on Windows CI; clicks, monitors, DPI, full-screen: W4–W11, W15–W16, W18, W51, W53–W56 |
| 17 | Interactive live wallpaper, restore original | VC, MV, KL | Wallpaper goes into WorkerW/Progman on Windows CI; Windows only; real PCs: W57–W63 |
| 18 | Optional AI-assisted animation (local ComfyUI, hardware check, approval) | VC, MV, KL | Against a stand-in ComfyUI only; real model: W78–W81. No paid service, nothing downloaded |
| 19 | Mouse interaction and context menu | VC, P | Click, double-click, hover, drag, resize, follow mouse, petting strokes, frequency, menu (pet, feed, water, play, trick, talk, follow, stay, walk, sleep/wake, size, opacity, display mode, change/edit pet, settings, hide, quit). **Virtual laser pointer and toys: not built (P)** |
| 20 | AI companion (Anthropic, OpenAI, Ollama; keys in OS storage; consent; history/memory controls) | VC, MV, KL | `companion.spec.ts` against stand-in servers; 14 unit tests; no tools or computer access given to the AI. **Voice input: KL** (needs an online recogniser). Real providers: W73–W77 |
| 21 | Productivity (Pomodoro, focus, break/water/stretch/bedtime/custom reminders, tasks, bubbles, snooze, quiet hours) | VC, P | `activities` UI test and unit tests; missed reminders after sleep handled; W64–W69. **Optional activity history: not built (P)** |
| 22 | Optional pet care with Companion Mode, no death or punishment | VC, MV | care unit tests and UI test; W70–W71 |
| 23 | Sound (on/off, volume, own sounds, per behaviour, per-pet mute, mute all, quiet hours) | VC, MV | sound unit tests, `behavior.spec.ts`; W72 |
| 24 | Built-in pet and wallpaper library | VC, B | Chelsea sample (CC0) kept and labelled; five drawn wallpaper scenes. **More open-licensed sample pets/wallpapers: B** (media hosts unreachable from this environment) |
| 25 | Complete user interface | VC | Home, My Pets, Studio, Activities, Wallpapers, Companion, Settings, Help |
| 26 | System tray and lifecycle (single instance, recovery shortcut, start with Windows) | VC, MV | tray UI test; Start with Windows only in the installed app: W12–W14, W17, W19 |
| 27 | Database and local storage (migrations, integrity) | VC | database unit tests; data paths in ARCHITECTURE.md |
| 28 | Backup, import and export | VC on Linux, IP on Windows | `backup.spec.ts`, 9 unit tests; Windows CI: see In Progress. Real PCs: W82–W85 |
| 29 | Performance and resource optimisation | VC, MV | presets, battery saver, usage readout; Linux readings in TESTING.md (not a real PC); W52, W86–W87 |
| 30 | Security and privacy (no telemetry, consent before upload, secure Electron) | VC | SECURITY.md; IPC validation and isolation tests |
| 31 | Licensing and dependency compliance | VC | ASSET_LICENSES.md; RMBG-2.0 and GPL pillow-heif excluded |
| 32 | Windows installer and distribution (unsigned NSIS, portable, checksums) | VC, MV, KL | CI builds the installer and portable exe and prints SHA-256; unsigned (SmartScreen warns); W1, W20, W30, W32, W89 |
| 33 | GitHub workflow and source control | VC | Branch `claude/beautiful-maxwell-ks88ug`; Linux and Windows workflows; PR for review, not merged |
| 34 | Comprehensive testing | VC, MV | 188 unit, 34 worker, 21 UI tests; manual W1–W90 |
| 35 | Error handling and diagnostics | VC | diagnostic report (no names or paths), log redaction tests, TROUBLESHOOTING.md |
| 36 | Documentation | VC | README, INSTALLATION_GUIDE, USER_GUIDE, TROUBLESHOOTING, ARCHITECTURE, SECURITY, TESTING, ASSET_LICENSES, ROADMAP, CHANGELOG |
| 37 | Continuous development rules | VC | Commits pushed per milestone; status and continuation prompt kept current |
| 38 | Final acceptance (35 steps) | MV | All 35 steps are built (laser/toys and activity history are extras, not acceptance steps); every step needs your check on a real PC: W1–W90. Step 34 (upgrade keeps pets): W90; step 35 (uninstall safely): W20 |
| 39 | Final deliverables (source, installer, docs, tests, PR) | VC, IP | Installer and portable exe as CI artifacts; PR is the last step |
| 40 | Session continuity | VC | CONTINUATION_PROMPT.md |
| 41 | Final execution | IP | This delivery |

## Continuation Point

If this session ends (prompt in [CONTINUATION_PROMPT.md](CONTINUATION_PROMPT.md)): check the
Windows CI run for the latest commit (backup UI test, portable exe built), record it under
"Verified Complete", then open or update the pull request for review. After that, only the manual
checklist and the optional items under "Pending" remain.
