# Architecture

This describes what exists now (Phase 1, priority P1: personalised photo pets). Parts planned
for later are marked.
The full target design is in [`phase-0/design-proposal.html`](phase-0/design-proposal.html).

## Overview

```
┌──────────────────────── Electron main process (Node) ────────────────────────┐
│ index.ts      startup, single instance, data folder, sandbox, protocol       │
│ controller.ts wires windows, tray, shortcut, IPC; applies settings changes   │
│ services/     SettingsService, PetService (library + visual models),         │
│               PetFiles (copies of the user's media), ProcessingService (jobs)│
│ worker/       WorkerClient: starts and talks to the Python worker            │
│ windows/      MainWindowController, PetWindowManager (one window per pet)    │
│ protocol.ts   mypet-asset:// (read-only, path-guarded image server)          │
│ security.ts   navigation/window-open/permission/download blocking            │
└───────┬──────────────────────────────┬──────────────────────────┬────────────┘
        │ typed IPC (zod-validated,    │                          │ JSON lines over
        │ sender-checked)              │                          │ stdin/stdout
┌───────▼────────────────┐  ┌──────────▼─────────────────┐  ┌──────▼──────────────────┐
│ Main window            │  │ Pet windows (one per pet)  │  │ Python worker           │
│ preload/app.ts → mypet │  │ preload/pet.ts → petHost   │  │ services/worker         │
│ React + Tailwind UI    │  │ PetPlayer + PixiJS sprite, │  │ BiRefNet (ONNX Runtime),│
│ Create My Pet, editor  │  │ alpha mask hit-testing     │  │ OpenCV, Pillow, NumPy   │
└────────────────────────┘  └────────────────────────────┘  └─────────────────────────┘
```

## Processing worker

`services/worker` is a small Python program the app starts on demand (and stops after a few idle
minutes). It does all image and video work, locally:

- **Background removal**: BiRefNet general-lite run directly with ONNX Runtime (CPU). The input
  handling matches rembg's (resize to 1024², ImageNet normalisation, sigmoid, min-max), so the
  results are the same as rembg's, without its heavy dependencies. A weak result (peak
  confidence below 0.35) is reported as "no pet found" instead of producing a ghost.
- **Refinement**: connected regions (two animals in one photo → keep one, selectable), edge
  softness and position, and foreground colour estimation (blur-fusion) so background colour
  doesn't bleed into fur at the edges.
- **Manual edits**: the app's brush editor writes a mask; `compose` rebuilds the cut-out from it.
- Groundwork for P2 (not exposed in the UI yet): video probing and frame extraction (OpenCV with
  its bundled LGPL FFmpeg), subject tracking, stabilisation, loop detection, and imports of frame
  folders, sprite sheets and animated GIF/WebP/APNG.

**Protocol.** One JSON object per line. Requests `{id, op, params}`; replies `ready`,
`progress`, `result` or `error` (with a code and a readable message). Jobs run one at a time;
`cancel` is cooperative. The worker only touches paths inside the pets folder (`--root`), checks
image magic bytes, limits pixel counts (decompression bombs) and video length, and writes files
atomically (`.part` then rename).

**Start-up.** `python -E -s -B run_worker.py --model … --cache-dir … --root …` with a minimal
environment (no user site-packages, no `PYTHON*` variables, no bytecode writes). The model's
SHA-256 is verified once and the result cached by size and modification time.

**Packaging.** `apps/desktop/scripts/prepare-runtime.mjs` assembles `build/generated/runtime/`:
python-build-standalone CPython, the wheels from `services/worker/requirements.lock` (installed
with `--require-hashes`), the worker code and the model, all SHA-256 checked. It then starts the
bundled worker and removes the background from a synthetic photo; any failure stops the build.
electron-builder copies the result to `resources/python`, `resources/worker` and
`resources/models`. `worker/runtime.ts` finds these in the installed app; in development it uses
`MYPET_PYTHON` (or `python3`) and the model from `MYPET_MODEL_PATH`, `<repo>/.models` or
`~/.cache/mypet-models`.

## Pets, photos and what the pet window draws

- A **pet** has a profile (name, species, personality and optional details), behaviour settings
  (for example `photoMotion`: still, gentle breathing or lively), **poses** (one per photo) and,
  from P2, **animations**.
- Adding a photo copies it into `pets/<petId>/originals/` (the user's own file is never
  changed or deleted), records its SHA-256 (duplicates are refused), and queues background
  removal. HEIC is decoded with Windows' own codec when installed.
- `PetService.visualModel()` turns a pet into what its window draws: a list of assets (poses
  and animations) with their foot point, on-screen height and facing; which asset each behaviour
  uses; and a shared **model box** so every asset stands on the same ground point. Behaviours
  without their own artwork fall back to related behaviours of the **same pet** only, and
  finally to the main photo. Another animal's artwork is never used.
- **Honest labels:** each pet is shown as a sample, a still photo, a photo with simulated motion,
  real movement from video, or AI-generated movement (`VisualKind`).
- The pet window's `PetPlayer` loads frames lazily, keeps the feet fixed when mirroring,
  plays loops, ping-pong or one-shot animations, adds the simulated breathing to photo poses, and
  limits the frame rate (2 fps for a still photo). Decoded frames are capped at 192 MB per
  window: assets that aren't on screen are released least recently used first (and their GPU
  textures with them) and loaded again when needed.

## Videos and animations (P2)

- `AnimationService` (main process) owns videos and animations; `ProcessingService` runs the
  worker jobs and shows their progress. Both report changes to the app and the pet windows.
- **Adding a video** copies it into `originals/`, then the worker's `probe_video` reads its
  length, size and frame rate (a video it can't read is removed again and reported), and
  `video_thumbnails` writes 12 JPEG previews to `pets/<petId>/media/<mediaId>/`. These details are
  kept in `pet_media.meta_json` (schema v3). Interrupted previews are made again at the next start.
- **Making an animation** stores the request (`VideoAnimationRequest`: part of the video, frame
  rate, subject point, stabilise, ground lock, auto loop) in `pet_animations.params_json` and runs
  `process_video` into an empty `animations/<id>/` folder. The worker removes the background from
  each frame, keeps the same animal across frames, smooths edges over time, stabilises, finds a
  loop point, and writes `frame_NNNN.png`, `manifest.json` (size, frame rate, foot point) and a
  thumbnail.
- **Imports:** animated images and sprite sheets are copied into `originals/` (kept, so they can
  be retried); frame images, and transparent WebMs decoded into PNG frames by the app window
  (Chromium keeps VP8/VP9 alpha, OpenCV's decoder doesn't), go to a temporary folder that is
  deleted afterwards. Frame data from the app is checked: PNG signature, at most 240 frames,
  8 MB each and 300 MB in total.
- **Approval:** every new animation starts unapproved, and `visualModel()` uses only approved,
  ready animations. Retrying is allowed only for failed animations, so approved frames are never
  replaced in place; "Make again…" creates a new animation.
- **Videos in the app** are streamed by the asset protocol with byte ranges (`206`, `416`), only
  from the pets folder and only for video types, up to 2 GB. The clip dialog falls back to the
  preview images when Chromium can't play the file.
- **Previewing a behaviour** sends a `play` update to the pet's window and returns to idle after
  the clip (6–20 s).

## Packages

| Package | Role |
|---|---|
| `packages/shared-types` | App config (`app-config.json`), numeric limits, settings schema, IPC channel names and payload schemas, shared TypeScript types. `ipc-channels.ts` has no dependencies, so preloads stay tiny. |
| `packages/database` | Schema migrations (`PRAGMA user_version`), backup with `VACUUM INTO`, and repositories for settings, pets and placement. |
| `packages/desktop-overlay` | Pure functions for the pet window: size from image and scale, placement from normalised anchors, multi-monitor resolution, dragging, resizing about the feet, alpha masks and hit-testing, PNG header parsing. No Electron imports, so it is fully unit-tested. |
| `apps/desktop` | The Electron app. Built with electron-vite (main, preload, renderer), packaged with electron-builder. |

Workspace packages are consumed as TypeScript source and bundled into the app at build time.

## The pet window

- One small `BrowserWindow` per pet: frameless, transparent (`#00000000`), no shadow, not
  resizable, no taskbar button. On Windows it is a tool window (`type: 'toolbar'`), so it is
  not in Alt+Tab.
- Size: a pet's main photo is drawn 180 px tall at 100 % (lying and sleeping poses lower), and
  the window is sized to the model box that fits all of the pet's poses and animations, plus a
  12 px margin. Scale ranges from 25 % to 300 %, and the window never exceeds 1400 px.
- Position is stored as the pet's **feet** (bottom centre) relative to a display's work area,
  as `xNorm`/`yNorm` between 0 and 1, plus a display key `id@x,y,WxH`. On restart or a display
  change, the display is found again by exact key, then by bounds, then by id, then the
  primary display. The window is always clamped inside the work area, so it can't end up
  behind the taskbar or off-screen.
- **Mouse handling.** In interactive mode the window ignores the mouse
  (`setIgnoreMouseEvents(true, { forward: true })`) but still receives mouse moves. The
  renderer checks each position against an alpha mask of the image. Over a visible pixel it
  asks the main process to start accepting clicks; elsewhere clicks fall through to the
  desktop. Forwarding exists only on Windows and macOS. On Linux the whole window is
  clickable (`hitTestMode: 'window'`). In click-through mode the window ignores the mouse
  completely.
- **Dragging** is done by the main process: on pointer-down the renderer sends `drag-start`,
  the main process polls the cursor every 16 ms and moves the window, and on pointer-up (or
  focus loss) it stores the new position.
- **Rendering:** PixiJS 8 with WebGL, imported with `pixi.js/unsafe-eval` so no `eval` is
  needed under the strict CSP. If WebGL is unavailable, a plain `<img>` is used.
- The window is shown with `showInactive()` once the first frame has been drawn, so it never
  flashes or steals focus.

## The Windows desktop helper (P4)

`apps/desktop/native/desktop-helper/DesktopHelper.cs` is a small C# 5 program, built by
`scripts/build-helper.mjs` with the .NET Framework 4.x compiler that ships with Windows 10 and 11
(nothing is downloaded), and installed as `resources/helper/mypet-desktop-helper.exe`. The app
starts it on first use (`main/native/desktop-helper.ts`) with its own process id, then talks to it
over stdin/stdout: one command per line (`<id> <command> <args>`, plain words only), one JSON reply
per line, and `{"event": ...}` lines for events. It is per-monitor DPI aware and works in physical
pixels; the app converts with `screen.dipToScreenRect` / `screenToDipPoint`.

| Command | What it does |
|---|---|
| `desktop-only-add/remove <hwnd>` | Desktop Only: inserts the window just above the desktop (`SetWindowPos`), again whenever another window comes to the front (`SetWinEventHook(EVENT_SYSTEM_FOREGROUND)`) |
| `wallpaper-attach <hwnd> x y w h`, `wallpaper-move`, `wallpaper-detach` | Live wallpaper: makes the window a child of the desktop's wallpaper layer |
| `pointer-watch on/off` | While on, reports the mouse position and main button, only while it is over the bare desktop |
| `fullscreen` | Whether the foreground window of another app covers its whole monitor |
| `get-wallpaper`, `set-wallpaper`, `refresh-wallpaper` | Read, set and redraw the Windows wallpaper (used for saving and restoring it) |
| `is-behind`, `parent-of`, `probe`, `hello` | Read-only checks used by tests and diagnostics |

The only undocumented technique is the live wallpaper layer: the message `0x052C` to `Progman`
asks Explorer to create its `WorkerW` layer (as wallpaper apps have done since Windows 8). The
helper finds two layouts: **legacy** (a top-level `WorkerW` behind the icons) and
**progman-child** (Windows 11 24H2: `SHELLDLL_DefView` and `WorkerW` are children of `Progman`;
the wallpaper goes between them). If neither is found, attaching fails, and the display shows
**Couldn't place it** with the reason. There is no fallback to a window over the desktop.
`TaskbarCreated` (Explorer restarted) is reported as an event, and the app places its wallpapers
again. The helper only moves windows of the process that started it, and never changes system
files or the shell.

## Live wallpaper (P4)

- `main/windows/wallpaper-window.ts` (`WallpaperManager`): one frameless, unfocusable window per
  display that has a wallpaper, sized to the display, loaded with `renderer/wallpaper`, and
  attached by the helper once the page has drawn. A **preview** is an ordinary window, titled and
  labelled as a preview.
- Profiles (`wallpaper_profiles`), which display shows which (`wallpaper_displays`), and saved
  state such as the original Windows wallpaper (`app_state`) are in the database (migration 4).
  Pictures and videos are copied into `<data>/wallpapers/` and served by the asset protocol.
- The page draws the background (a scene on a canvas at up to 30 fps, a picture, a muted looping
  video, or a colour) and the pets, each with the same `PetPlayer` as the pet windows (DOM
  renderer), positioned in CSS pixels.
- Pets in wallpapers have their own `BehaviorEngine`, with ids `<display>|<pet>`, and a host that
  maps frames to the wallpaper's area. The ground is the scene's ground line, or the taskbar's top.
- A live wallpaper gets no input (it is behind the icons). With **Pets react to the mouse** on, the
  helper's pointer events are converted to the wallpaper's coordinates and sent to the page, which
  does the same hit test, petting and click detection as for pet windows.
- It pauses with the pets (lock, sleep, tray pause, full-screen apps) and optionally on battery.
  Display changes, resume from sleep, Explorer restarts and windows closed by Windows trigger a
  re-sync (at most 3 recoveries a minute).

## Reminders, tasks and the focus timer (P5)

- `services/activity-service.ts` (`ActivityService`, no Electron, injectable clock): reminders
  (`reminders` table, migration 5) repeat every N minutes **at the computer** (the count restarts
  after you've been away) or at a time on chosen days; tasks (`tasks`) remind once at their due
  time. Snoozing stores `snoozed_until`. On start, daily reminders from the last 12 hours and
  overdue tasks are reported once as missed (optional). The Pomodoro state is in `app_state`, so a
  running timer survives a restart; one that ran out long before is stopped quietly.
- Focus mode (a running focus session, or switched on by hand) and quiet hours hold break, water
  and stretch reminders, and make the behaviour engine treat the time as quiet.
- Messages wait in a queue (one per reminder or task). The controller shows the oldest in
  `windows/bubble-window.ts`: one transparent, frameless window shown **inactive** above the pet
  that says it (the reminder's pet if it's on screen, otherwise the newest pet on screen), which
  follows the pet window's `move` events and stays inside the display. The pet stops and sits for a
  moment. With no pet on screen, a Windows notification is shown once instead. Every message can
  also be answered on the Activities page.
- The tray offers **Start a focus session** / **Stop the focus timer** and **Reminders and tasks…**.

## Pet care (P5)

- Pure rules in `packages/desktop-overlay/src/care.ts` (decay per hour, floors per mode, effects of
  feeding and so on, mood, talk phrases); `services/care-service.ts` stores needs per pet in
  `pet_care` (migration 6) and is ticked every minute with the pets on screen. Time while the pets
  are paused, locked, asleep, off the desktop or the app is closed doesn't count, and at most an
  hour is counted at once. In Care mode the pet asks through the same speech-bubble queue.

## Activity history (0.4.0)

- `activity_log` (migration 8): kind, pet (set to null if the pet is removed), a short fixed
  detail, minutes, a count and the time. `database/src/history.ts` merges the same event for the
  same pet within 10 minutes into one row with a count.
- `services/history-service.ts` records from the controller (pats, clicks, care, toys, naps on
  return when **Sleep when I'm away** is on) and from `ActivityService` (focus sessions with the
  minutes actually spent, reminders and tasks done). It does nothing while turned off, and is pruned
  to the retention at start, every 6 hours and when the setting changes. Summaries are per local
  day. `IPC_HISTORY` (query, clear) serves `components/HistoryCard.tsx`.

## AI companion chat (P5)

Optional; off by default. The app page (`pages/Companion.tsx`) talks to `CompanionService` in the
main process through `IPC_COMPANION` channels (app page only, zod-validated).

- **Providers** (`services/chat-providers.ts`): `AnthropicClient` (official `@anthropic-ai/sdk`,
  `beta.messages.create` with `output_config.effort: low` and the server-side refusal fallback on
  models that support it; the connection test lists models), `OpenAIClient` (HTTPS
  `/v1/chat/completions`, test `/v1/models`) and `OllamaClient` (`/api/chat` with `stream: false`,
  test `/api/tags`, loopback addresses only). All are text in, text out, with no tools.
- **Keys** (`services/secret-store.ts`): `SecretStore` encrypts with `safeStorage`
  (`main/companion-ipc.ts` `electronCipher`), one file per provider under `<data>/secrets/`.
- **Readiness**: enabled → (online) secure storage → key saved → agreement recorded → model
  chosen. `send` checks this every time, so the page can't skip a step.
- **Prompt** (`buildSystemPrompt`): the pet's own name, species, breed, age note and personality,
  the user's memory notes (if on), and what it can't do. Up to `contextMessages` earlier messages
  of the same chat go along (trimmed to start with the user's turn).
- **Storage**: `chat_messages` (per pet, cascade-deleted with the pet) and `chat_memory`
  (migration 7). With "keep chats" off, messages live in memory only and saved ones are deleted.
- A reply makes the pet on the desktop do its talking pose (`BehaviorEngine.speak`). **Talk** in
  the pet menu opens the page with that pet while the companion is on.

## Voice input (0.4.0)

- Renderer (`components/VoiceInput.tsx`): **Speak** calls `speechArm` (main arms `MicrophoneGate`
  for 5 s if voice input is ready), then `getUserMedia({ audio })`; an `AudioContext` at 16 kHz
  with a `ScriptProcessorNode` collects samples in memory (at most 30 s). **Stop** sends one
  `Float32Array` with `speechTranscribe`; **Cancel** drops it.
- Main (`services/speech-service.ts`): validates the samples, writes a 16-bit WAV to
  `<data>/speech/tmp`, runs the worker's `transcribe` job with the chosen model and language, and
  deletes the WAV. Model downloads use `fetch` with a size cap and a streaming SHA-1, to a `.part`
  file renamed only after the check; status goes to the page on `IPC_SPEECH.changed`.
- Worker (`mypet_worker/speech.py`): reads the WAV with the standard library, loads the model once
  through the compiled `_pywhispercpp` module (whisper.cpp), greedy decoding, no context between
  recordings, and drops whisper's bracketed noise tags. The worker's allowed roots include
  `<data>/speech`.

## AI animation generation (P5)

Optional; the user runs ComfyUI. `GenerateCard` (in Animation Studio) uses `IPC_GENERATION`
channels (app page only, zod-validated) handled by `GenerationService`.

- **`ComfyClient`** (`services/generation-service.ts`): `GET /system_stats` (version, devices,
  memory), `POST /upload/image`, `POST /prompt` (node errors are shown), `GET /history/{id}`
  (errors and `output` images or GIFs, ordered by node), `GET /view` (50 MB cap), and to stop,
  `POST /queue` (delete) then `POST /interrupt`. Loopback addresses only.
- **Workflow**: an API-format ComfyUI workflow chosen by the user, stored at
  `<data>/generation/workflow.json`; it must contain `{{PET_IMAGE}}`, and may use `{{PROMPT}}` and
  `{{SEED}}`.
- **Run**: uploading → queued → running → downloading → importing → done (or failed/cancelled),
  pushed to the page through `IPC_GENERATION.changed`. Results are written to the pet's temporary
  folder and imported by `AnimationService.importGenerated` (several pictures become a frame
  animation, one animated GIF/WebP is imported as such; optional background removal by the
  worker), with source `generated` and not approved.
- **Hardware line** (`main/generation-ipc.ts`): memory and CPU from `os`, GPU from
  `app.getGPUInfo('complete')`; ComfyUI's own report (`/system_stats`) is what matters for speed.

## Backups and pet packages (P6)

`BackupService` (`services/backup-service.ts`) with `archive.ts` for ZIP files (yazl/yauzl), reached
through `IPC_BACKUP` (`main/backup-ipc.ts`; files are chosen in main-process dialogs).

- **Pet package** (`.mypet`): `mypet-package.json` (format, versions, the pet's rows from `pets`,
  `pet_media`, `pet_poses`, `pet_animations`, `pet_behaviors`, and every file's size and SHA-256)
  plus the pet's folder under `pet/` (without `tmp/`). Import extracts to `staging/import-<id>/`,
  checks, then `insertPetRows` puts the rows in under new ids (old ids replaced in every string,
  so JSON settings and references follow) and `PetFiles.copyIntoNewPet` copies the files with
  renamed names. Duplicates: same pet id, or the same set of media SHA-256s.
- **Backup** (`.mypetbackup`): `mypet-backup.json` plus `db/mypet.db` (a `VACUUM INTO` snapshot),
  `pets/`, `wallpapers/` and `generation/`. `stageRestore` extracts to `staging/restore/` and
  checks it; `confirmRestore` writes `restore-pending.json` and the app relaunches;
  `applyPendingRestore` (in `index.ts`, before the database opens) moves the current folders to
  `backups/before-restore-<time>/` and the staged ones into place, then migrations run as usual.

## Performance presets and diagnostics (P6)

- `settings.performance` (`preset`, `batterySaver`); `effectivePerformance` picks Low while on
  battery (Electron `powerMonitor`). The profile (`petFps`, `cacheMB`, `wallpaperFps`) is sent to
  pet windows (`OverlayInit/Update.perf`: `PetPlayer.setPerformance` caps the draw rate and the
  decoded-frame budget) and wallpaper windows (scene frame rate and its pets' players).
- `main/support-ipc.ts` (`IPC_SUPPORT`): `appUsage` sums `app.getAppMetrics()` per process type;
  `diagnostics` builds the report (`services/diagnostics.ts`); `saveDiagnostics` writes the last
  report shown. The build's commit (`__MYPET_COMMIT__`, from `GITHUB_SHA` or `git rev-parse`) is
  set by `electron.vite.config.ts` and shown in Help, the sidebar and reports.

## Data

Everything lives in one folder:

| Platform | Folder |
|---|---|
| Windows | `%LOCALAPPDATA%\MyPetDesktop` (local, not roaming, so pet media never syncs through a roaming profile) |
| Other | `<appData>/MyPetDesktop` |
| Tests / portable | `MYPET_DATA_DIR` if set |

```
MyPetDesktop/
  db/mypet.db          SQLite (WAL); schema version in PRAGMA user_version
  backups/             automatic copy before each schema upgrade (newest 5 kept)
  pets/<petId>/originals/   the app's copies of the user's photos and videos
  pets/<petId>/poses/<id>/  source.png, mask_auto.png, mask.png, cutout.png, thumb.png
  pets/<petId>/media/<id>/  a video's preview images (thumb_00.jpg…)
  pets/<petId>/animations/<id>/  frame_0000.png… + manifest.json + thumb.png
  pets/<petId>/tmp/         frames being imported (deleted afterwards)
  cache/               worker cache (model verification result)
  logs/main.log        local log, rotated at 1 MB, 3 kept; never sent anywhere
  secrets/<provider>.key  AI companion API keys, encrypted with safeStorage (only if the user saved one)
  generation/workflow.json  the user's ComfyUI workflow (only if they chose one)
  staging/             imports and restores being checked (removed afterwards)
  restore-pending.json a checked backup to swap in on the next start
  backups/before-restore-<time>/  data replaced by a restore (never deleted by the app)
  electron/            Chromium profile data (moved here with app.setPath('userData'))
```

Schema v1: `pets`, `pet_placement` (one row per pet: active flag, display key, anchor,
scale, opacity) and `settings` (one JSON row per section, each validated and merged
field-by-field with defaults, so one bad value never resets everything). Schema v2 adds profile
and behaviour columns to `pets`, `is_hidden`/`activated_at` to `pet_placement` (several pets can
be on the desktop at once), and `pet_media`, `pet_poses`, `pet_animations` and `pet_behaviors`.
Schema v3 adds `pet_media.meta_json` (a video's frame rate and preview images). Later versions:
v4 live wallpapers, v5 `reminders` and `tasks`, v6 `pet_care`, v7 `chat_messages` and
`chat_memory`.
Triggers clear behaviour assignments and main-photo references when a pose or animation is
deleted. Processing interrupted by a crash is marked as failed on the next start, so it can be
retried. A database written
by a newer app version is refused with a clear message, and nothing is changed.

Sample pets ship in `resources/builtin-pets/<key>/` with a `pet.json` manifest (validated
with zod) and are registered in the library on first start, but never activated
automatically.

## IPC

The channels are listed in `packages/shared-types/src/ipc-channels.ts`. Every handler in the
main process:

1. Checks that the sender is one of our windows **and** that its top frame shows our page
   (`app/index.html` or `pet/index.html`).
2. Validates its arguments with zod (`PetIdSchema`, `PlacementUpdateSchema`, the strict
   `SettingsPatchSchema` and others).

The main window can read and change settings, pets and placement. The pet window can only
report hover, drag, wheel-resize, right-click and ready, and read its own initial state.

## Startup sequence

1. Set the app name and AppUserModelID, resolve and create the data folder, move `userData`
   into it, and start the log.
2. Enable the renderer sandbox, register the `mypet-asset` scheme, install navigation guards.
3. Take the single-instance lock. A second launch opens the existing window.
4. When ready: harden the session, open and migrate the database, load the sample pets,
   start the asset protocol, create the controller (tray, recovery shortcut, IPC), show the
   active pet, and show the main window unless the app was started with `--hidden`.

Closing the main window keeps the app running in the tray. The pet stays, and a one-time
notification explains this. **Quit** in the tray menu exits.
