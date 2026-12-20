# Changelog

## 0.4.0 (unreleased): Phase 1, P6 and final delivery

### Added

- **Pet packages:** Export a pet to a `.mypet` file and **Import a pet…** as a new pet (new ids,
  never overwrites; the same pet is noticed and only added again after confirmation).
- **Backup and restore** in Settings: one `.mypetbackup` file with everything except saved keys;
  restores are checked, applied on restart, and keep the replaced data in `backups/`.
- Safe archive reading: names, links, sizes, counts, hashes and the backup's database schema are
  checked before anything is used.
- **Performance presets** (Low / Balanced / High) for pets and animated wallpapers, **Use Low on
  battery**, and a live line with MyPet's own processor and memory use.
- **Diagnostic report** in Help: shown first, saved only where chosen, no names or file paths.
- The build's commit is shown in Help, the sidebar and reports.
- **Portable build** (`MyPetDesktop-Portable-<version>-x64.exe`, unsigned): no installation,
  keeps its data in `MyPetDesktop-data` next to the exe; Start with Windows is off there.
- `docs/TROUBLESHOOTING.md`: common problems and what to do, in the app's own words.
- **Toys and a laser pointer** (pet menu → **Play with a toy**): a laser dot, ball, feather toy, toy
  mouse or butterfly, drawn by MyPet. Pets with their own walking animation run or walk to it and play
  with their own artwork; photo-only pets (or pets told to stay in one place) turn to watch. One toy
  at a time, on the pet's display; it ignores the mouse and never takes focus. Put away from the menu
  or the tray, after a while by itself, and whenever pets are paused, a full-screen app is open, focus
  time or quiet hours start, or you're away.
- **Activity history** (Activities page, on by default, can be turned off): pats and clicks, meals,
  water, play and toys, naps while you were away, focus sessions, reminders done and tasks done,
  kept only in the local database (migration 8, `activity_log`). Totals and a bar per day for
  today, 7 or 30 days or chosen dates, filtered by kind and pet; entries kept 7, 30, 90 (default) or
  365 days; **Clear history**. Task and reminder texts aren't copied, and nothing outside MyPet is
  recorded. Included in full backups, not in pet packages.
- **Voice input** (AI Companion → Voice input, off by default): a **Speak** button records only
  after you press it (at most 30 seconds, with a red recording indicator, **Stop** and **Cancel**),
  turns the speech into text on this computer with whisper.cpp, and puts the text in the message
  box to check before you press **Send**. The speech model (75 or 142 MB, MIT) is an optional
  download from the whisper.cpp model page, checked against its published SHA-1. The microphone
  is otherwise refused to every page. Replies can still be read aloud with Windows voices.

### Changed

- Help: the "What's coming" list is gone (everything planned is in); notes on backups added.
- A duplicated pet now starts at the default position (it already started off the desktop).
- Version 0.4.0. The Windows build workflow also uploads `BUILD-INFO.txt` (version, commit, run,
  build time, Electron version, unsigned), `THIRD-PARTY-NOTICES.md` and `runtime-manifest.json`.
- The installed app contains `resources\licenses\THIRD-PARTY-NOTICES.md`.
- UI review from real screenshots of every page in both themes: switches that are off now have a
  visible border and knob (they were nearly invisible in the dark theme); the sidebar shows only
  the version and build; Help covers toys, the activity history and voice input; the chat hint
  reads "Ollama on this computer".
- Windows CI also downloads the tiny speech model (SHA-1 checked), speaks a sentence with the
  Windows system voice and checks the transcript, directly and through the app.
- The manual checklist is grouped into 13 areas with a "do these first" list; W91–W100 are new.

### Fixed

- On Windows, photos and sounds were stored as `originals\file`, which made exported pet packages
  fail to import ("damaged or wasn't made by MyPet"). New files use `/`; exporting and importing
  accept pets stored either way. Found by the Windows CI run of the backup UI test.

## Phase 1, P5 (companion features)

### Added

- **Activities** page: focus timer (Pomodoro: sessions, short and long breaks, pause, finish early,
  auto-continue), focus mode, reminders (break, water, stretch, bedtime, your own; every N minutes
  at the computer or at a time on chosen days; per-pet), tasks with due times, and message settings.
- **Speech bubbles**: the pet on the desktop says reminders, due tasks and timer messages in a
  bubble that never takes focus; Done, Snooze, Dismiss; a Windows notification when no pet is on
  the desktop; missed reminders and overdue tasks reported once on start.
- Focus sessions and quiet hours keep pets calm and hold repeating reminders.
- Tray: start or stop the focus timer; **Reminders and tasks…**.
- Optional **pet care**: Off (default), Companion mode (needs never below 40%, no asking) or Care
  mode (lower, the pet asks politely); needs change only while the pet is on the desktop; nothing
  bad ever happens. Care card on the pet's page.
- **Sounds**: add your own recordings to a pet (MP3, WAV, OGG, M4A, FLAC; checked by their first
  bytes, copied, max 10 MB), choose one per moment (petted, eating, drinking, playing, talking,
  sleeping, waking, jumping), mute a pet, volume, quiet during quiet hours and focus, optional
  generated message chime. No sound recordings are bundled.
- Pet menu: **Pet**, **Feed**, **Give water**, **Play**, **Talk** (fixed phrases by mood and
  personality), **Do a trick**.
- Database migrations 5 (reminders, tasks) and 6 (pet care).
- Optional **AI Companion** page: chat with a pet through Ollama on this computer, or Anthropic
  (official SDK) or OpenAI with the user's own key, saved with the OS's protection (Electron
  safeStorage). Explicit agreement before anything is sent online, withdrawable; connection test
  (lists models, sends no message); model picker; memory notes; keep or forget chats; delete one
  or all chats; read replies aloud with an installed voice. Text only: no tools, files or web.
  **Talk** opens the chat while the companion is on. Database migration 7 (chats, notes).
- Validation errors now show their plain message instead of raw details.
- Optional **Make an animation with AI** in Animation Studio, through ComfyUI run by the user on
  this computer: address check (version, graphics cards, CPU-only warning), this computer's
  memory and graphics card, the user's own API-format workflow with `{{PET_IMAGE}}`,
  `{{PROMPT}}` and `{{SEED}}`, progress and Stop. Results become an AI-made animation that waits
  for approval. Nothing is downloaded or bundled.

## Phase 1, P4 (desktop only and live wallpaper)

### Added

- Windows desktop helper (`mypet-desktop-helper.exe`, C#, built with the compiler that ships
  with Windows): only moves MyPet's own windows, and changes nothing on its own.
- **Desktop only** mode: pets stay behind other windows and above the desktop.
- Pets pause while a full-screen app or game is in front (setting, on by default).
- **Live wallpaper**: scenes drawn by the app, your own pictures and videos, or a colour, per
  display, behind the desktop icons, with your pets living in it and reacting to the mouse over
  the bare desktop. Preview window on every system, labelled as a preview. Explorer restarts,
  sleep and display changes are handled. **Set as Windows wallpaper** and **Restore original
  wallpaper** (the original is saved first). Wallpapers page; tray items.
- Daily routine per pet (morning, day, evening, night; can be turned off), quiet hours for all
  pets, favourite activities, and pets on the same screen greeting each other.
- **Duplicate pet**: a separate pet with its own copies of every photo, cut-out and animation.
- Database migration 4 (wallpaper profiles, display assignments, saved app state), with the usual
  backup before upgrading.

### Fixed

- The desktop helper failed to start on Windows (it set the console encoding of a program that
  has no console). Unexpected helper errors now go to the app's log.

## Phase 1, P3 (a pet that lives on the desktop)

### Added

- Behaviour engine: each pet chooses what to do from its personality, activity level, bedtime and
  mealtimes, using only its own artwork. It walks across the screen only with its own walking
  animation (or glides, labelled simulated, if allowed), within its display and resting spot,
  and remembers where it stops.
- Reactions: hover stops and looks, petting (stroke the mouse) shows hearts, double-click plays a
  jump or play, dragging shows *Being picked up*; follow the mouse.
- Naps while you're away (system idle time only); pauses while the screen is locked, while the
  computer sleeps and with **Pause pets** in the tray.
- Pet page "On your desktop" settings: walk around, glide, follow mouse, reactions, mirroring,
  walking speed, bedtime and mealtimes. Settings → Pet activity.
- Right-click menu: Do something, Wake up, Stay in one place, Follow my mouse, Size, See-through,
  Move to display, Hide, Take off desktop, Edit. Tray lists several pets.
- Up to 5 pets on the desktop at once.

## 0.3.0: Phase 1, P2 (real movement from videos), 16 December 2026

Status: automated tests pass in the Linux development container; the Windows CI result and the
manual checklist (W33–W42) are tracked in [PROJECT_STATUS](docs/PROJECT_STATUS.md).

### Added

- **Animation Studio** (new in the navigation and on each pet's page):
  - **Videos:** drop or browse MP4, MOV, WebM or AVI (up to 2 GB and 10 minutes). The app
    copies the video, reads its length, size and frame rate, and makes 12 preview images.
  - **Make an animation** from part of a video: play the selection (or step through preview
    images when the built-in player can't show the file), set start and end, choose 8–24 frames
    per second with the frame count shown, pick your pet when there are several animals, keep it
    steady, keep the feet on the ground, and loop smoothly.
  - **Import** animated GIF/WebP/PNG, sprite sheets, frame images, and transparent WebM videos
    (decoded in the app so the transparency is kept). Backgrounds can be removed from imports
    that aren't transparent.
  - **Check and approve:** new animations are never used until you approve them. The editor
    previews the animation on transparent, light or dark backgrounds, mirrored if you like, with
    the ground line, and sets speed, size on the desktop, ground line, trim, loop / back and
    forth / once, the way the pet faces, and what it is used for.
  - **Behaviours:** choose which of your pet's own photos or animations it uses for each
    behaviour, and **Preview** one on the desktop.
- Pets with approved animations from video are labelled "Real movement from video".
- The pet window caps decoded frames at about 192 MB per pet, releasing animations that aren't
  on screen (least recently used first).
- Database schema v3: video details (frame rate, preview images) are kept with each video.

### Changed

- Videos are streamed to the app with byte ranges (for seeking), from the pets folder only.
- A finished animation is never made again in place, so approved frames can't be replaced by
  accident; "Make again…" creates a new version next to it.
- A problem on one page shows a message with **Try again** instead of blanking the window.

### Fixed

- The Windows build failed to move the unpacked Python runtime across drives (C: to D:).
- Replacing an animation's frames could close images the in-app player was still drawing.

## 0.2.0: Phase 1, P1 (your own pet from photos), 16 December 2026

Status: automated tests pass in the Linux development container; Windows CI result and the
manual Windows checklist (W1–W32) are tracked in [PROJECT_STATUS](docs/PROJECT_STATUS.md).

### Added

- **Create My Pet** wizard: profile (name, animal, personality, optional details), photos
  (drag and drop or browse, duplicates refused, HEIC through Windows' codec), cut-out review on
  light, dark and transparent backgrounds, and a motion choice with honest labels.
- **Local background removal** in a bundled Python worker: BiRefNet general-lite on ONNX Runtime
  (no upload, no account), multi-animal detection, edge refinement and foreground colour
  estimation. "No pet found" is reported instead of an empty result.
- **Photo editor:** edge softness and position, choosing one of several animals, erase/restore
  brush with softness, undo/redo, zoom and pan, compare with the original, crop, replace and
  undo all edits.
- **Pet page:** photos (main photo, what the pet is doing, facing), movement, profile, put on or
  take off the desktop, hide for now, and delete (the app's copies only; your files stay).
- **Several pets on the desktop at once**, each drawn from its own visual model (feet on one
  ground line for every pose), with simulated breathing for photo pets and a low frame rate for
  still photos.
- **Self-contained installer runtime:** CPython 3.13.18, hash-locked wheels and the model, all
  SHA-256 checked, smoke-tested at build time and again inside the packaged app on CI. The
  Windows artifact includes `SHA256SUMS.txt`.
- Database schema v2 (profiles, media, poses, animations, behaviour assignments, several active
  pets), with clean-up triggers and recovery of interrupted processing.
- Worker groundwork for P2 (not in the UI yet): video probing and frame extraction, tracking,
  stabilisation, loop detection, and frame-folder, sprite-sheet and animated-image imports.
- Tests: 84 unit tests, 34 worker tests (including the real model) and 8 UI tests, among them an
  end-to-end "Create My Pet" test using a synthetic photo made from the licensed sample cat.

### Changed

- Logs write the home folder as `~`, so they don't contain your account name.
- The Help page and user guide describe the photo pet; the roadmap now lists videos next.

### Fixed

- The worker's pinned package versions were inconsistent (NumPy 2.5 with OpenCV 4.12, and a
  Pillow version not on PyPI). They are now a tested, hash-locked set.

## 0.1.0: Phase 1, milestone 1A (foundation), 3 December 2026

Status: automated tests pass on Linux and Windows (GitHub Actions); manual verification on a Windows PC pending.

### Added

- Monorepo (npm workspaces) with Electron 45, React 19, TypeScript 6, Tailwind 4, Vite 8
  (electron-vite 6), PixiJS 8, SQLite (better-sqlite3 13) and zod 4.
- Product name and identifiers in one file (`packages/shared-types/src/app-config.json`):
  **MyPet Desktop**.
- Main window: Home, My Pets, Settings and Help, in the cream and brown theme from the
  approved design, with light and dark modes. Features from later milestones are shown
  disabled and labelled.
- Transparent desktop pet window: no frame or shadow, feet-anchored on the work area, drag,
  Ctrl + scroll resize, opacity, per-pixel click-through around the pet (Windows), an optional
  full click-through mode, keep on top, show/hide, reset position, multi-monitor placement
  that survives display changes, and a native right-click menu.
- System tray menu, one-time "still running" notice, and the recovery shortcut
  Ctrl + Alt + Shift + P.
- Local data folder (`%LOCALAPPDATA%\MyPetDesktop`): SQLite with migrations, a backup before
  each upgrade, settings that survive bad values, and a rotated local log.
- Sample pet: "Chelsea" (CC0 photo, background removed with BiRefNet, MIT).
- Security: sandboxed renderers, strict CSP, validated and sender-checked IPC, a path-guarded
  `mypet-asset://` protocol, navigation, permission and download blocking, binary fuses,
  and no network requests at start-up.
- Tests: 60 unit tests and 7 UI tests that drive the real app.
- CI: Linux checks on every push; a Windows workflow that runs the tests and builds the x64
  NSIS installer (per-user install; the uninstaller asks whether to keep your data).
- Documentation: README, ARCHITECTURE, DEVELOPMENT_ROADMAP, PROJECT_STATUS,
  INSTALLATION_GUIDE, USER_GUIDE, SECURITY, TESTING, ASSET_LICENSES, CHANGELOG.

## 0.0.0: Phase 0 (design), 3 December 2026

- Design proposal with mockups (`docs/phase-0/design-proposal.html`). Approved.
