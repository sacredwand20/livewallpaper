# Security and Privacy

## Privacy promises

- **Local-first.** Pets, photos, videos and settings stay in one folder on your computer
  (`%LOCALAPPDATA%\MyPetDesktop` on Windows). There is no account and no cloud storage.
- **No telemetry, analytics or crash reporting.** The app makes no network requests of its
  own. Chromium's automatic spell-check dictionary download is switched off. (During
  development, a run of the packaged app showed it contacting Google's CDN for dictionaries;
  that was fixed and a re-run showed no connections.)
- **No uploads.** Photos are never sent to an external AI service. Any optional online feature
  in a later phase will ask first, every time.
- **Your files are never deleted** without explicit confirmation. Uninstalling asks whether to
  keep your pets and settings, and defaults to keeping them.
- The log file (`logs/main.log`) stays on your computer. It records app events (start-up,
  errors, blocked requests), not your photos or their names. Your home folder (which contains
  your Windows account name) is written as `~`.
- No API keys or credentials are stored in the repository or the app.

## Electron hardening

| Measure | Where |
|---|---|
| `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true` for every window, plus `app.enableSandbox()` | `windows/*.ts`, `index.ts` |
| Strict Content Security Policy: `script-src 'self'`, no `unsafe-eval`, no remote origins; images only from the app or `mypet-asset:` | `electron.vite.config.ts` |
| Minimal preload APIs: the main window gets `window.mypet`, the pet window gets `window.petHost`; no raw `ipcRenderer` | `preload/*.ts` |
| Every IPC call checks the sender's window and page URL and validates its arguments with zod | `main/ipc.ts` |
| Navigation away from the app's own pages is blocked, and the check fails closed if it errors. `window.open` is denied; plain `https:` links open in the default browser. `<webview>` is blocked | `main/security.ts` |
| All permission requests (camera, microphone, notifications from pages, etc.) are denied, and downloads are cancelled | `main/security.ts` |
| `mypet-asset://` serves only `.png/.webp/.jpg` files inside two fixed folders. It rejects dot segments, encoded separators, hidden files and unknown hosts, resolves symlinks and re-checks containment, caps size at 64 MB and sets `nosniff` | `main/asset-path.ts`, `main/protocol.ts` |
| PNG headers are checked before use, and images over 8192 px per side are refused | `desktop-overlay/src/png.ts` |
| The dev-server URL is honoured only in unpackaged builds and only for `http://localhost` | `main/pages.ts` |
| Single-instance lock | `main/index.ts` |
| Packaged binary fuses: `RunAsNode` off, `NODE_OPTIONS` ignored, `--inspect` ignored, app loaded only from the asar, cookie encryption on | `electron-builder.config.cjs` |
| No application menu in packaged builds (no reload or devtools shortcuts); DevTools are disabled in packaged builds | `main/index.ts`, `windows/*.ts` |

The Chromium OS sandbox is turned off only when `--no-sandbox` is passed. The automated
Linux UI tests do this because Chromium refuses to run as root in containers. The product
never passes it.

## The processing worker

Photos and videos are processed by a separate Python program bundled with the app.

| Measure | Where |
|---|---|
| Started only when needed, as a child process with a minimal environment: an allowlist of variables, `-E` (ignore `PYTHON*` variables), `-s` (no user site-packages), `-B` (no bytecode writes) | `main/worker/worker-client.ts`, `main/worker/runtime.ts` |
| Reads and writes only inside the pets folder (`--root`); any other path is refused | `services/worker/mypet_worker/ops.py` |
| Files are recognised by their content (magic bytes), not their names. Size limits: photos 60 MB, videos 2 GB and 10 minutes, at most 80 megapixels (decompression bombs refused) | `main/services/pet-files.ts`, `mypet_worker/images.py`, `mypet_worker/video.py` |
| The user's files are copied into the app's folder first; the worker only ever reads the copy. Outputs are written to a temporary file and then renamed | `pet-files.ts`, `images.py` |
| The model's SHA-256 is verified before first use; a mismatch stops processing | `mypet_worker/model.py` |
| Supply chain: CPython, every wheel (with `--require-hashes`) and the model are pinned by SHA-256 and checked at build time; the built runtime must pass a real background-removal smoke test | `apps/desktop/runtime.lock.json`, `services/worker/requirements.lock`, `scripts/prepare-runtime.mjs` |
| The worker makes no network connections. It needs none: the model ships with the app | |
| Edited masks from the editor are checked (PNG, same size as the photo, at most 40 MB) before use | `main/services/processing-service.ts` |
| Frames decoded in the app (transparent WebM) are checked: PNG signature, 2–240 frames, at most 8 MB each and 300 MB in total; they are written to a temporary folder inside the pet's folder and deleted after import | `shared-types/src/pets.ts` (`FrameDataImportSchema`), `main/services/animation-service.ts` |
| Videos are served to the app's own pages only from the pets folder, only as video types, with validated byte ranges; other files and folders are refused as before | `main/asset-path.ts`, `main/protocol.ts` |
| Paths stored with videos (preview image names) are checked against the names the app itself writes before they are turned into URLs | `main/services/animation-meta.ts` |

## The desktop helper and live wallpaper

| Measure | Where |
|---|---|
| The helper only acts on commands from MyPet over stdin; it has no network code and opens no files except reading/writing the Windows wallpaper setting when asked | `native/desktop-helper/DesktopHelper.cs` |
| It only moves windows that belong to the MyPet process that started it | `Ours()` in the helper |
| Command arguments are plain words (`[A-Za-z0-9+/=._-]`); paths are sent base64-encoded | `main/native/desktop-helper.ts` |
| Mouse: position and main button only, only while the mouse is over the bare desktop, only while a live wallpaper with pets is on and **Pets react to the mouse** is on. Keys, other apps' contents and screenshots are never read | `PollPointer()` in the helper, `wallpaper-window.ts` |
| The Windows wallpaper is changed only by **Set as Windows wallpaper** and **Restore original wallpaper**; the original is saved once, before the first change | `main/controller.ts`, `services/wallpaper-service.ts` |
| Wallpaper files are recognised by their first bytes, copied into the app's folder (the user's file is never changed), at most 1 GB, and served only from that folder | `services/wallpaper-service.ts`, `main/asset-path.ts` |
| The wallpaper page is sandboxed like the pet window; its bridge can only report pointer events on its own pets | `preload/wallpaper.ts`, `main/wallpaper-ipc.ts` |
| The helper is unsigned like the rest of the app | |

## Reminders, tasks and speech bubbles

| Measure | Where |
|---|---|
| Reminders, tasks and the focus timer are stored only in the local database; message history is kept in memory for at most 24 hours | `services/activity-service.ts` |
| "Away" for repeating reminders uses only the system idle time (the same reading as for naps), never keys or app contents | `main/controller.ts` |
| The bubble window is sandboxed, never takes focus when it appears, and its bridge can only answer the bubble it is showing, with one of that bubble's own choices | `preload/bubble.ts`, `main/activities-ipc.ts` |
| Everything the app page sends (reminder text, schedules, task titles and due times) is validated with zod (lengths, times, limits of 50 reminders and 500 tasks) | `shared-types/src/activities.ts` |
| Bubble text is set with `textContent`, never as HTML | `renderer/bubble/main.ts` |
| Sounds are recognised by their first bytes (never by name), at most 10 MB, copied into the pet's folder and served only from there; only sounds of the same pet can be assigned to it | `services/pet-files.ts`, `services/pet-service.ts` |

## Activity history

| Measure | Where |
|---|---|
| Only MyPet's own events are recorded (pats, care, toys, naps while away from the idle time, focus sessions, reminders and tasks marked done); never keys, screens, windows, browsing or other apps | `services/history-service.ts`, `main/controller.ts` |
| No free text: the detail is a fixed word (for example the toy or reminder kind), reduced to `[a-z0-9 -]` and 40 characters; task and reminder titles aren't stored | `services/history-service.ts` |
| Stored only in the local database, pruned to the chosen retention (7–365 days) at start and every 6 hours; can be turned off and cleared | `database/src/history.ts` |
| Queries are zod-validated (dates, at most 400 days, at most 500 entries returned) and answered to the app page only | `shared-types/src/history.ts`, `main/history-ipc.ts` |

## Voice input

| Measure | Where |
|---|---|
| The microphone is refused to every page, except an audio-only request from the main app page within 5 seconds of pressing **Speak**, while voice input is on and its model is installed; one request per press; the camera is never allowed | `main/security.ts` (`MicrophoneGate`, `allowsMicrophone`), `main/speech-ipc.ts` |
| No continuous listening: recording stops on Stop, Cancel, after 30 seconds, or when the page goes away; a recording indicator is shown throughout | `components/VoiceInput.tsx` |
| Speech is transcribed locally by whisper.cpp in the worker; samples are written to one temporary WAV in `speech/tmp` and deleted straight after (and at start); nothing is uploaded | `services/speech-service.ts`, `worker/speech.py` |
| The text is only placed in the message box; sending it is a separate, normal chat message with the usual consent rules | `pages/Companion.tsx` |
| Models are downloaded only on request from a pinned address, limited to 200 MB, checked against the SHA-1 published by whisper.cpp, and loaded only after that check (the worker also checks the file's header); speech models aren't in backups | `services/speech-service.ts`, `shared-types/src/speech.ts` |
| Fake microphone switches exist only for automated tests of unpackaged builds | `main/index.ts` |

## AI companion chat

| Measure | Where |
|---|---|
| Off by default. Online providers need a saved key **and** the user's recorded agreement (with the time) before anything is sent; the agreement can only be given through its own dialog, never through a general settings change, and can be withdrawn | `services/companion-service.ts`, `main/controller.ts` (`updateSettings`) |
| API keys are encrypted with Electron `safeStorage` (Windows DPAPI for the user's account) in `secrets/<provider>.key` (mode 0600). Keys are never sent back to a page, never logged and never put in error messages. Where the OS can't protect them (Linux without a keyring: Electron's `basic_text` fallback) keys are refused | `services/secret-store.ts`, `main/companion-ipc.ts` |
| No hard-coded keys; the Anthropic client is given only the saved key and a fixed address (environment variables such as `ANTHROPIC_API_KEY` or a base URL are not read) | `services/chat-providers.ts` |
| Text only: no tools, function calling, files, images, web access or system access are offered to any model, and the system prompt tells the pet it has none. Replies are shown as text (React escaping), never as HTML | `services/chat-providers.ts`, `pages/Companion.tsx` |
| Ollama addresses must be on this computer (127.0.0.1, localhost, [::1]; no path, query or credentials) | `shared-types/src/companion.ts` |
| Error messages are fixed, plain texts by status (the provider's response body is not read on errors, so nothing echoed from the request can leak into the UI) | `services/chat-providers.ts` |
| Chats are stored locally (or only in memory when "keep chats" is off, which also deletes saved ones); memory notes are only what the user typed in, max 30 × 200 characters | `packages/database/src/companion.ts` |
| Every argument from the app page is validated with zod (provider, key format, message ≤ 2,000 characters, ids); only the app page can use these channels; one request per pet at a time, 90 s timeout, cancellable | `main/companion-ipc.ts` |
| Test-only stand-ins (fake key protection, local fake servers) work only in an unpackaged build with `MYPET_TEST_CHAT=1` and only with `http://127.0.0.1:<port>` addresses | `main/companion-ipc.ts` |
| Spoken replies use only voices installed on the computer (`localService`), so the text isn't sent to an online voice | `pages/Companion.tsx` |

## AI animation generation (ComfyUI)

| Measure | Where |
|---|---|
| Off until the user sets it up; no model, workflow or custom node is downloaded, installed or bundled | `components/GenerateCard.tsx` |
| The ComfyUI address must be on this computer (127.0.0.1, localhost, [::1]; no path, query or credentials), so the pet's photo never leaves the computer through this feature | `shared-types/src/generation.ts` |
| The workflow file is chosen through the main process's own dialog (the page never passes a path), limited to 1 MB, must be ComfyUI's API format with `{{PET_IMAGE}}`, and is copied into the app's data folder. Placeholders are replaced in string values only | `main/generation-ipc.ts`, `services/generation-service.ts` |
| Only the chosen pose's own cut-out of this pet is uploaded. Results are downloaded only as ComfyUI `output` files with image extensions (png, webp, jpg, gif), at most 300 files and 50 MB each, written under the pet's temporary folder with names MyPet chooses, then checked by their first bytes before import | `services/generation-service.ts`, `services/animation-service.ts` |
| The new animation is marked as AI-made and is **not used until the user approves it** | `services/animation-service.ts` |
| One run at a time, a 1-hour limit, cancellable (removes it from ComfyUI's queue and interrupts it); arguments are validated with zod; only the app page can use these channels | `main/generation-ipc.ts` |

## Backups and pet packages

| Measure | Where |
|---|---|
| Files are only read and written where the user picks them in the main process's own dialogs; a page can't name a path | `main/backup-ipc.ts` |
| Reading an archive: only plain relative names (no drive, root, `..`, hidden files, backslashes or Windows device names, at most 8 levels), only the folders that kind of file may contain, no links or special files, no encryption, no duplicates (case-insensitive), at most 50,000 files / 16 GB for a pet and 500,000 / 256 GB for a backup, sizes enforced while reading. Everything is extracted into a new folder under `staging/`, which is deleted afterwards | `services/archive.ts` |
| Every file is checked against the SHA-256 and size listed in the archive's manifest; unlisted or missing files are refused | `services/archive.ts` |
| Pet packages: the manifest is validated with zod; rows must belong to the one pet, use only columns this database has, and have unique ids; media paths must point at files in the package. The pet gets new ids and a free name; nothing is overwritten | `services/backup-service.ts`, `packages/database/src/pet-assets.ts` |
| Backups: the database must pass SQLite's integrity check (opened read-only with `trusted_schema` off) and its tables, indexes and triggers must be exactly what MyPet's own migrations create for its version, so a crafted file can't bring its own triggers or views. A newer version is refused | `services/backup-service.ts` |
| A restore is applied on the next start, before the library opens; the data it replaces is moved to `backups/before-restore-…`, never deleted, and moved back if anything fails | `services/backup-service.ts` (`applyPendingRestore`) |
| Backups never include saved API keys, logs, browser data, caches or older backups | `services/backup-service.ts` |

## Diagnostics and performance

| Measure | Where |
|---|---|
| The diagnostic report is made on the computer, shown in full before saving, and saved only where the user chooses; nothing is uploaded | `main/support-ipc.ts`, `components/DiagnosticsCard.tsx` |
| It contains counts, not pet names; agreement times become yes/no; log lines have the home folder replaced (logger) and then every file path removed | `services/diagnostics.ts` |
| CPU and memory figures come from Electron's own process metrics; nothing about other programs is read | `main/support-ipc.ts` |

## Known gaps

- **The installer is not code-signed.** Windows SmartScreen will warn on first run. Signing
  needs a paid certificate and will not be added without your approval.
- ASAR integrity validation is not enabled yet. It will be evaluated with the final
  production build (P6).
- The bundled Python runtime and model are outside the ASAR archive (they must be real files).
  They are protected by the per-user install folder's permissions, like the rest of the app.
- Dependency audit: `npm audit` is turned off in `.npmrc` to keep installs quiet. Run
  `npm audit --omit=dev` before each release.

## Reporting a problem

Open an issue in the repository. Do not attach personal photos.
