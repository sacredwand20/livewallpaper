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

### Unit tests (Vitest), 209 tests in 24 files

| File | Tests | Covers |
|---|---|---|
| `packages/desktop-overlay/src/geometry.test.ts` | 12 | Pet and window size from image and scale (aspect clamps, extremes), feet-anchored placement on the work area, clamping, normalised anchor round-trips, resize keeps the feet, dragging clamped above the taskbar, display re-identification when monitors change or are unplugged, scale steps |
| `packages/desktop-overlay/src/hit-test.test.ts` | 10 | Alpha mask (threshold, downsampling keeps 1-px details clickable, bad input), image placement inside the window, window point → pet hit test, PNG header reader |
| `packages/desktop-overlay/src/cache.test.ts` | 2 | The pet window's decoded-frame budget: least recently used animations are released first, never the one on screen |
| `packages/desktop-overlay/src/behavior.test.ts` | 18 | Behaviour choice offers only what the pet has its own artwork for (a photo-only pet never walks unless gliding is allowed; gliding never runs), personality and activity level shift the odds, bedtime and mealtimes (including across midnight), fewer repeats, durations that finish an animation's pass, walking ranges per resting spot, walk targets inside the display and away from other pets, walking beside the mouse, steady steps, petting gesture recognition (and ignoring passes, jitter and slow strokes) |
| `apps/desktop/src/main/behavior/behavior-engine.test.ts` | 19 | The engine with fake timers and a fake window host: photo-only pets never move; a pet with its own walking animation walks within its display, faces the way it goes and saves its spot; "walk around" off; gliding only when allowed; hover stops walking and looks at you; petting hearts and reactions setting; double-click; picked up shows "held" (not for a quick click); naps while away and wakes; autonomous off keeps pets idle but menu commands work; pauses while locked; a sleepy pet mostly sleeps at bedtime; several pets |
| `packages/desktop-overlay/src/model.test.ts` | 5 | The model box shared by all of a pet's poses (feet on one ground line), stage size rounding and cap, behaviour fallbacks that only use the same pet's artwork |
| `packages/database/src/database.test.ts` | 19 | Wallpaper profiles, display assignments and saved app state; migrations v1→v2, idempotence, backup before upgrade, rollback of a failing migration, refusal of a newer schema, settings persistence and recovery, several active pets, hiding, profile edits, media/pose/animation repositories, behaviour assignment refuses another pet's artwork, clean-up triggers, cascade delete |
| `apps/desktop/src/main/main-utils.test.ts` | 29 | Data folder resolution, data subfolders, sample-pet folder, the asset URL guard against 19 hostile URLs, log redaction of the home folder (account name), byte ranges for video streaming (suffix, open-ended, clamped, unsatisfiable, multi-range refused), video types served only as videos |
| `apps/desktop/src/main/services/animation-meta.test.ts` | 5 | Frames a part of a video becomes, trim checks, stored video requests (damaged ones rejected), video details keep only preview files the app named, import settings |
| `apps/desktop/src/main/services/pet-files.test.ts` | 2 | Files recognised by their first bytes: JPEG, MP4, HEIC, GIF; sounds (WAV, OGG, FLAC, tagged and untagged MP3, M4A); WebP and AVI aren't taken for sounds; a program is refused |
| `apps/desktop/src/main/services/care-service.test.ts` | 5 | Care off returns nothing; Companion mode drops slowly (about 10%/h for water), never below 40%, never asks; Care mode floor 10%, asks at most every two hours, feeding helps, switching back lifts needs to 40%; only time on the desktop counts, at most an hour at once; sleeping restores energy; mood and talk phrases |
| `apps/desktop/src/main/services/activity-service.test.ts` | 9 | With a fake clock: the usual reminders added once and off; repeating reminders count time at the computer, wait while away and restart afterwards, one bubble per reminder, snooze; break/water/stretch held during focus and quiet hours (your own aren't), and the setting to turn holding off; daily reminders on time, reported once as missed after a restart, not reported when that's off, never for times before they were made; tasks due, done from the bubble, overdue on start, snooze, re-reminded after a new due time, clear finished; the focus timer: pause and resume, survives a restart, break offer, long break after four, stop; a timer that ran out long ago stops quietly; messages off shows nothing |
| `apps/desktop/src/main/services/pet-service.test.ts` | 2 | Duplicating a pet: every media, pose and animation gets a new id, references between them (main pose, behaviour assignments, the video an animation came from) point at the copies, files are copied under the new ids (temporary files aren't), the copy starts off the desktop, deleting the original leaves the copy whole; names are never reused; samples and pets still being processed can't be copied |
| `apps/desktop/src/main/services/wallpaper-service.test.ts` | 4 | Wallpaper files recognised by their first bytes (JPEG, PNG, APNG, GIF, WebP, animated WebP, MP4, WebM; programs refused); a picture is copied once, the original is untouched and only MyPet's copy is deleted; files that aren't what their name says are refused; scenes, the default scene, and the Windows wallpaper saved only once |
| `apps/desktop/src/main/services/companion-service.test.ts` | 14 | With fake servers: Anthropic (official SDK) sends the key, system prompt and turns with no tools and reads only text; declined requests and refused keys give plain messages; connection tests only list models (Anthropic, OpenAI, Ollama); Ollama only on this computer; nothing sent while off; an online provider needs a saved key and the user's agreement; keys stored encrypted and refused without OS protection; history, recent context and memory notes; "keep chats" off writes nothing and deletes saved chats; a failed reply saves nothing; memory limit; the pet's own identity in the prompt |
| `apps/desktop/src/main/services/generation-service.test.ts` | 7 | Against a real stand-in ComfyUI HTTP server on 127.0.0.1: workflows must load the pet's photo through `{{PET_IMAGE}}` in API format; photo, prompt and seed filled in; the hardware ComfyUI reports; a workflow and a finished photo are needed; a full run uploads the pet's cut-out, collects only `output` images and imports them for approval; ComfyUI's own errors and unimportable files are reported; Stop asks ComfyUI to drop the run and adds nothing |
| `apps/desktop/src/main/services/backup-service.test.ts` | 9 | Archive names (traversal, absolute, drive, backslash, hidden, device names, depth); archives with `../`, a link, an unexpected folder, too many bytes or files, or not a ZIP are refused before anything is written outside a new folder; a pet exported and imported into another library keeps its profile, photos, cut-out, animation, sound and behaviour assignments under new ids, starts off the desktop and leaves no staging files; the same pet (or one with the same photos and sounds) is reported as a duplicate and added only when confirmed, as "Chelsea (imported)"; tampered files, extra files, a media path pointing outside, an unknown column, a row of another pet, a newer schema and a non-package are each refused with nothing added; pets still processing can't be exported; a backup restored on the next start brings back the library and wallpapers, keeps the replaced data, leaves keys alone and isn't applied twice; a backup whose database has an extra trigger is refused, and cancelling removes the staged copy |
| `apps/desktop/src/main/services/diagnostics.test.ts` | 5 | File paths (Windows, UNC, home, POSIX, in JSON) removed from log lines while web and asset addresses stay; only the end of a long log; the report has versions, commit, hardware, counts, preset and usage, and agreement times only as "agreed"; process metrics summed per type; Low on battery only with the battery saver on |
| `apps/desktop/src/main/native/desktop-helper.test.ts` | 4 | The helper client: line splitting, command encoding (only safe words), not available off Windows, window handles from Electron's native handle |
| `packages/desktop-overlay/src/playground.test.ts` | 4 | Toys: each starts on the floor (butterfly in the air) inside its display's area; the ball slows, bounces off the edges and is batted by the pet; the laser, mouse and feather pick new spots inside the area and rest; the mouse runs away from the pet and only dashes past it when cornered; toys expire |
| `apps/desktop/src/main/services/history-service.test.ts` | 5 | Activity history: nothing recorded while off; detail words cleaned and shortened; repeated pats within 10 minutes merge into one entry with a count; per-local-day summaries with focus and nap minutes, filters by kind and pet; retention pruning; clear; pets removed later keep their entries without a name |
| `apps/desktop/src/main/services/speech-service.test.ts` | 6 | Voice input with a stand-in download: a model is kept only if its SHA-1 matches, fetched from the pinned address; a wrong checksum, an oversized answer or a server error leave nothing behind; cancel; leftovers from a crash removed at start; transcribing needs voice input on and a model, accepts only `Float32Array` samples up to 30 s, and deletes the temporary WAV straight after; the WAV writer |
| `apps/desktop/src/main/security.test.ts` | 1 | The microphone gate: only `media` with audio only, only from the app page, only within 5 s of **Speak**, only when voice input is ready; video, mixed, other pages, other permissions and expired or used presses are refused |
| `apps/desktop/src/main/worker/worker-client.test.ts` | 13 | Worker client against a fake worker: start on demand, serial jobs, progress, errors, cancel then kill after a grace period, crash recovery and restart, late exit events from a replaced process, idle shutdown, environment allowlist, home-folder redaction in messages; plus the **real Python worker** answering `hello` and refusing a path outside the data folder |

### Worker tests (pytest), 39 tests, `services/worker/tests`

| File | Tests | Covers |
|---|---|---|
| `test_images.py` | 6 | Format sniffing by magic bytes, EXIF rotation, existing transparency, decompression-bomb and size limits, corrupt files, atomic PNG writes |
| `test_matting.py` | 5 | Region detection and keeping one of two animals with its soft fur fringe, edge shift and softness, foreground colour estimation removes background colour from edges, trimming |
| `test_animation.py` | 6 | Subject tracking (with and without a hint), temporal smoothing, stabilisation (feet and scale locked, timestamp-aware), loop detection and cross-fade |
| `test_video.py` | 7 | Video sniffing, probing, frame extraction (exclusive end, sampling rate), thumbnails, the full `process_video` pipeline on a synthetic clip, too-long videos refused |
| `test_speech.py` | 5 | Speech: only 16 kHz mono 16-bit WAV up to a minute is read; a damaged model and paths outside the data folder are refused; the whisper.cpp binding loads; **with a real model** (Windows CI): silence gives no words, and a sentence spoken by the Windows system voice is transcribed with its key words (skipped without the model) |
| `test_server.py` | 10 | Protocol: ready/hello, unknown ops and bad lines, paths outside the data folder refused, missing model message, cancel, transparent PNGs skip the model, compose after a mask edit (and refusing an empty result), the selected-animal mask the editor starts from; **with the real model**: background removal of the synthetic photo matches the known cat shape (IoU > 0.85), and a blank photo reports "no pet found" |

The synthetic test photo is the licensed sample cat pasted onto a generated background; no
personal media is used anywhere in the tests.

### UI tests (Playwright driving Electron), 24 tests (two Windows-only, one screenshot-only)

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

`apps/desktop/e2e/behavior.spec.ts`:

| Test | What it checks |
|---|---|
| Petting and activity settings | Stroking the mouse back and forth over the sample cat shows floating hearts and the *petted* reaction; the hearts disappear; with reactions turned off nothing happens; **Pets do things on their own** off is saved across a restart |
| The pet's own sound | A generated tone (a WAV written by the test, not a recording) is added to the sample pet; the same file twice and a fake `.mp3` are refused → assigned to *petted* → stroking the pet plays it in the pet window; the user's file is unchanged → with the pet muted, petting plays nothing → deleting the sound clears the assignment and keeps the user's file |
| Walking | A pet made from **synthetic** frames (a drawn blob, not an animal) gets an approved walking animation through the real worker; its page reports it as walking; **Preview** walking moves the pet window sideways (by more than 20 px), at the same height, within the display's work area; when it stops, the saved position matches where it is; turning off "walk around" reports it staying in place |

`apps/desktop/e2e/activities.spec.ts`:

| Test | What it checks |
|---|---|
| Reminders, tasks and the focus timer | The four usual reminders exist and are off → **Show a test message** opens the bubble window above the sample pet ("Chelsea (sample) says"), without focus, and lists it on the page; **Dismiss** in the bubble hides it → a task due in 2 s makes the bubble say "Task due"; **Done** in the bubble finishes the task → a task added on the page → a daily reminder (18:30, weekdays) added, shown as "At 18:30, on weekdays", deleted → the focus timer starts (focus mode on, 24–25 min left), pauses, resumes, finishes early (1 session today), starts a break (focus mode off) and stops → tasks, reminders and today's count survive a restart |
| Activity history | Feeding, water, two pats and a finished task (through the app's own API) show as totals and entries on the Activities page; two pats a moment apart are one entry "(2 times)"; the task's text is not in the history; **Show** filters to meals; turning the history off stops recording; **Clear history** asks first and empties it |
| Optional pet care | Care is off at first (no needs) → **Companion mode** in Settings explains its 40% floor → the sample pet's page shows **Care for Chelsea** "Feeling great" with five needs → **Feed** raises Food, and the pet on the desktop shows hearts (it has no eating artwork; another animal's is never used) → turning care off hides the needs |

`apps/desktop/e2e/companion.spec.ts` (stand-in servers on 127.0.0.1; no real provider is contacted):

| Test | What it checks |
|---|---|
| AI companion | Off at first → turned on → a LAN Ollama address is refused with a plain message → the stand-in Ollama's model is found by **Test connection** and picked → a memory note is added → a chat reply arrives; the request has the pet's own name, the note, no tools and no key → the chat is still there after leaving the page → **Anthropic**: messages can't be typed until a key is saved (the key field disappears, "Key saved") and then until the user agrees (no request reaches the stand-in before) → **Test connection** only lists models → the agreement dialog lists what's never sent → after **I agree** a reply arrives through the official SDK with the key and earlier messages → the key is in neither the page nor the log → **Withdraw** blocks sending again → **Delete this chat** empties it |
| Voice input | With voice input off, the page's own microphone request is refused and **Speak** can't be armed → turned on, the model list shows the downloaded model; **Download** first explains size (142 MB), source and MIT licence and **Cancel** downloads nothing → once armed, a camera request is still refused → **Speak** shows the red recording label with **Stop** and **Cancel** → **Stop**: on Linux CI the stand-in model is reported as damaged and nothing is sent; on Windows CI, with the real model and Chromium's fake microphone playing the Windows voice's sentence, the text containing "cat" appears in the message box, nothing reaches the chat server until **Send**, then the reply arrives → **Cancel** discards a recording → no recording is left on disk |

`apps/desktop/e2e/toys.spec.ts`:

| Test | What it checks |
|---|---|
| Toys from the pet menu | The real right-click menu offers **Play with a toy** → the ball's window is click-through, never focusable, inside the work area on the floor → a pet with its own walking animation moves toward it and bats it → starting another toy replaces it (one at a time) → starting focus time puts it away and the menu says "Focus time is on: toys are put away" → **Put the toy away** works; screenshots of each toy when requested |

`apps/desktop/e2e/review-screens.spec.ts` runs only with `MYPET_REVIEW=1` and a screenshot folder:
it captures every page in the light and dark themes at two window sizes, for UI review.

`apps/desktop/e2e/generation.spec.ts` (a stand-in ComfyUI on 127.0.0.1 that returns **synthetic** frames of the licensed sample cat; no real model runs):

| Test | What it checks |
|---|---|
| Make an animation with AI | A LAN address is refused → **Check ComfyUI** reports the stand-in's version and graphics card, and the page shows this computer's hardware → a workflow in editor format is refused with the "Export (API)" hint → an API workflow with `{{PET_IMAGE}}` and `{{PROMPT}}` is accepted → **Make animation** uploads the sample pet's cut-out, sends the filled workflow, downloads the frames and adds an animation made with AI, **not approved**, with the right frame count → a second run is stopped with **Stop**, which deletes it from the queue and interrupts ComfyUI |

`apps/desktop/e2e/backup.spec.ts` (dialogs stubbed to return chosen paths; the pet's file is a generated tone):

| Test | What it checks |
|---|---|
| Pet packages, backup and restore | **Export Biscuit…** writes a `.mypet` (no `.part` left) → **Import a pet…** notices it's the same pet and changes nothing → **Add as a separate pet** opens "Biscuit (imported)" with the same profile, its own copy of the sound (new id) still assigned, off the desktop; the user's file is unchanged → a file that isn't a package is refused → **Make a backup…** → a pet added afterwards → **Restore from a backup…** shows the details, **Cancel** changes nothing → **Restore and restart**: the app quits (relaunch is skipped in tests only) and the next start has exactly the backed-up pets, keeps the replaced library in `backups/before-restore-…` and says so in Settings |

`apps/desktop/e2e/performance.spec.ts`:

| Test | What it checks |
|---|---|
| Presets, measured use, diagnostic report | The sample pet's window starts on Balanced; **Low** reaches it and caps its draw rate at 12 frames a second or less; the usage line shows measured processor and memory use and the preset; **High** is saved → readings for each preset are printed (see Latest results) → **Make a diagnostic report…** shows the report with the build commit and counts, without the pet's name or the data folder path → **Save report…** writes exactly what was shown |

`apps/desktop/e2e/wallpaper.spec.ts`:

| Test | What it checks |
|---|---|
| Scene wallpaper with the sample pet | On Linux the page says live wallpapers aren't available and the switch and **Restore** are disabled → a *Starry night* scene is added and the pet on the desktop joins it → **Preview** opens a window titled "Wallpaper preview (not your real wallpaper)" with the preview note → the canvas has a sky and a ground of different colours and changes over 0.7 s (it moves) → the pet stands on the ground inside the window → stroking it there shows hearts and *petted*, and the engine reports it → changing the scene updates the open preview → a picture is copied once (a second copy is reported as a duplicate), the user's file is unchanged, and a fake `.png` is refused → the picture shows in the preview → deleting removes MyPet's copy (not the user's file) and closes the preview → profiles survive a restart |

`apps/desktop/e2e/windows-desktop.spec.ts` (Windows with the built helper only; skipped elsewhere):

| Test | What it checks |
|---|---|
| Live wallpaper | Turning it on places a wallpaper window for the main display; a second copy of the helper reads its parent window, which must be the desktop's wallpaper layer (`WorkerW` or `Progman`); the Windows wallpaper was saved first; the sample pet lives in it; turning it off removes the window |
| Desktop Only | The app reports the helper available; a second copy of the helper reads the real stacking order: with **Keep on top** the pet is topmost and nothing ordinary is above it; after **Desktop only** is turned on (with Notepad open) the pet is no longer topmost, is behind another window and still above the desktop window; turning it off makes it topmost again |

`apps/desktop/e2e/create-pet.spec.ts` and `studio.spec.ts` (need the model; skipped without it):

| Test | What it checks |
|---|---|
| Create My Pet, end to end | Profile form → the engine status says processing is local → a synthetic photo is added (a second copy is refused as a duplicate) → the **real worker and model** remove the background → the user's file is unchanged and the app's copy in `originals/` has the same SHA-256 → the cut-out is about 402 × 300 with a transparent corner and an opaque cat → the review page → the hand-editing brush erases part of the cat, and after **Save changes** the cut-out is narrower → gentle breathing is chosen → the pet appears in a transparent desktop window, labelled "Photo with simulated motion" → **Duplicate** makes "Biscuit (copy)" with its own folder, off the desktop; deleting the copy leaves Biscuit's files → deleting the pet removes its window and folder while the user's photo stays |
| Animation Studio, end to end | All media is **synthetic** (the licensed sample cat moving over a generated background, made by `e2e/fixtures/make_media.py`). A 3-second MP4 is added (a second copy is refused) → its length, size, frame rate and 12 preview images are read by the worker → the clip dialog (the built-in player can't play this MPEG-4 Part 2 file, so the previews are shown instead) makes 0.0–0.5 s at 8 fps = 4 frames → the **real model** removes the background from each frame; the result has a transparent corner and an opaque cat, and is **not used until approved** → the editor shows all frames; **Looks good, use it** approves it for *Walking* and the pet's label becomes "Real movement from video" → an animated PNG (6 frames, timing read from the file) and 6 frame images are imported with their transparency kept; retrying a finished animation is refused → where `ffmpeg` with VP9 is installed, a transparent WebM is decoded in the app and imported with its alpha (skipped, and noted, elsewhere) → with the APNG used for *Idle*, the pet goes on the desktop, **Preview** shows walking in the pet window and it returns to idle by itself → trims beyond the last frame are refused → removing the video keeps the animation made from it and leaves the user's file unchanged → deleting the idle animation clears that behaviour → no page errors in the app window |

## Latest results

### 0.4.0 final build, 20 December 2026, commit `7e82dfe`

**Linux container (automated only):** typecheck clean, unit tests 209/209, worker 37 passed and 2
skipped (the two need a speech model, which can't be downloaded here), UI tests 22 passed and 3
skipped (2 Windows-only, 1 screenshot review).

**Windows on GitHub Actions** ([run 50597744304](https://github.com/sacredwand20/livewallpaper/actions/runs/50597744304)):
unit tests 208 passed and 1 skipped, UI tests 24 passed and 1 skipped, helper smoke test 7/7, runtime
smoke test passed before and after packaging, offline voice transcription exact on a synthesized
sentence, and installer plus portable built. Sizes and SHA-256 are in
[PROJECT_STATUS](PROJECT_STATUS.md#final-automated-verification-commit-7e82dfe).

Performance on the Windows runner, measured the same way as the Linux readings below (CI virtual
machine, no graphics card, not a real PC):

| Run | Low | Balanced | High |
|---|---|---|---|
| `c1e53b7` | 5.6 % CPU, 498 MB | 10.5 % CPU, 498 MB | 10.4 % CPU, 479 MB |
| `7e82dfe` | 5.6 % CPU, 501 MB | 10.5 % CPU, 500 MB | 10.1 % CPU, 477 MB |

None of the manual checks W1–W100 below has been run.

### P6 performance readings, 17 December 2026, Linux container (not a real PC)

Real readings from `app.getAppMetrics()` in `e2e/performance.spec.ts`: the sample pet (a photo with
breathing motion, drawn at most 24 frames a second) on the desktop, 8 seconds per preset after
settling, on a virtual display (Xvfb) with software rendering, 4 CPU threads. CPU is per cent of
one core summed over all of MyPet's processes; memory is the summed working set.

| Run | Low | Balanced | High |
|---|---|---|---|
| 1 | 3.6 % CPU, 605 MB | 6.5 % CPU, 607 MB | 5.7 % CPU, 590 MB |
| 2 | 3.5 % CPU, 606 MB | 6.6 % CPU, 608 MB | 7.6 % CPU, 592 MB |
| 3 (full UI suite) | 4.0 % CPU, 611 MB | 7.2 % CPU, 612 MB | 6.1 % CPU, 597 MB |

Low roughly halves CPU use for this pet. High and Balanced differ little here because a photo pet
never draws faster than 24 frames a second; the difference shows with video animations of more
than 30 frames a second. Memory is mostly Chromium's own processes and barely changes. These
numbers say nothing reliable about a real Windows PC with a graphics card: see W86–W87.


### P3 (behaviour), 16 December 2026, Linux container (automated only)

Commit `941b829` and later. `npm run typecheck` passes; **121/121 unit tests**; **11/11 UI
tests** in 2.7 min under Xvfb with the bundled runtime (petting 7.3 s, walking 11.4 s, Create My
Pet 40.4 s, Animation Studio 1.3 min, where the transparent WebM step ran). Real walking on a
Windows desktop, DPI scaling and idle detection still need W43–W52.

### P3 on Windows (GitHub Actions), 16 December 2026

Commit `b52cd04`, [run 49791928987](https://github.com/sacredwand20/livewallpaper/actions/runs/49791928987), `windows-latest`.

| Check | Result |
|---|---|
| Unit tests | 120 passed, 1 skipped (the real-worker check, which needs Python on the PATH) |
| Runtime smoke test | Pass: 407 × 307 in **16.4 s** on the CI runner (16.6 s inside the packaged app) |
| UI tests with the bundled runtime | **11 / 11 passed** in 2.2 min: petting 8.1 s, walking (the pet window moved across a real Windows desktop session) 8.0 s, Create My Pet 24.6 s, Animation Studio 58.6 s. The transparent WebM step was **skipped** on the runner (no ffmpeg with VP9 there) |
| NSIS installer | Built, unsigned: `MyPetDesktop-Setup-0.3.0-x64.exe`, 370,717,247 bytes, SHA-256 `637cbaf0b0bb89c168987d207ba69eba325f4592cc041e09326e3bbee5dc57e2`. Artifact `MyPetDesktop-Windows-x64-b52cd04…` (370,712,855 bytes zipped) is kept until 30 December 2026 |

This is a Windows Server runner with synthetic input, not a physical PC: W43–W52 still apply.

### P2 (Animation Studio), 16 December 2026, Linux container (automated only)

Commits `7301c33` and later on `claude/beautiful-maxwell-ks88ug`.

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm test` | **93 / 93 passed** |
| `npm run build` | Pass |
| `npm run test:e2e` | **9 / 9 passed** (1.8–2.0 min in total; the Animation Studio test about 70 s, including removing the background from 4 video frames with the real model, and the transparent WebM step, which ran here because this container has `ffmpeg`) |

Bugs found by these tests and fixed: replacing an animation's frames closed the old bitmaps while
the in-app player could still draw them, which blanked the whole app window. The player now
releases frames only after the new ones are on screen, and a page error boundary keeps one
broken page from blanking the window.

### P2 on Windows (GitHub Actions), 16 December 2026

Commit `7301c33`, [run 49752641351](https://github.com/sacredwand20/livewallpaper/actions/runs/49752641351),
`windows-latest` (Windows Server 2025), Node 22.23.5. The job took 6 min 34 s.

| Check | Result |
|---|---|
| Unit tests | 90 passed, 1 skipped (the real-worker check, which needs Python on the PATH) |
| Runtime smoke test | Pass: cut-out 407 × 307 in **12.7 s**, on the CI runner |
| UI tests with the bundled runtime | **9 / 9 passed** in 1.8 min. "Create My Pet" 20.3 s; the Animation Studio test (video import and previews, a clip made into an animation by the real worker, approval, behaviours, APNG and frame imports, desktop preview, trims, deletion) **54.5 s** |
| NSIS installer | Built, unsigned: `MyPetDesktop-Setup-0.2.0-x64.exe`, 370,678,399 bytes, SHA-256 `7e6a1cd6f6d096cb112353001ca80e12b2b797c772962bb3691fd3df1b126b9c` |
| Smoke test inside the packaged app | Pass: 407 × 307 in **12.7 s** |

The log doesn't show whether the transparent WebM step ran on the runner (it runs only when
ffmpeg with libvpx-vp9 is installed). From the next run the test prints this. The version
number in this installer is still 0.2.0; 0.3.0 starts with the next commit.

### P1 on Windows (GitHub Actions), 16 December 2026

Commit `a0196ad`, [run 49748765426](https://github.com/sacredwand20/livewallpaper/actions/runs/49748765426),
`windows-latest` (Windows Server), Node 22.23.5. The first P1 run (`c7cd4f0`,
[49748025122](https://github.com/sacredwand20/livewallpaper/actions/runs/49748025122)) failed:
moving the unpacked Python from the runner's temp folder on C: to the checkout on D: is not
allowed (`EXDEV`). The runtime is now unpacked in place.

| Check | Result |
|---|---|
| Unit tests | 83 passed, 1 skipped (the real-worker check, which needs Python on the PATH) |
| Bundled runtime: Python 3.13.18 for Windows, wheels installed with `--require-hashes`, model checked | Pass. Sizes: `python` 364.8 MB, `worker` 0.1 MB, `models` 224.0 MB |
| Runtime smoke test (synthetic photo through the bundled worker and model) | Pass: cut-out 407 × 307 in **12.5 s**, including model verification and loading, on the CI runner |
| UI tests with the bundled runtime | **8 / 8 passed** in 49.5 s; "Create My Pet" end to end with the real model in 21.5 s |
| NSIS installer | Built, unsigned: `MyPetDesktop-Setup-0.2.0-x64.exe`. The artifact (installer and `SHA256SUMS.txt`) is 370.6 MB zipped. From the next run, the checksums and exact size are also printed in the job log |
| The same smoke test run inside the packaged app (`dist/win-unpacked/resources`) | Pass: 407 × 307 in **12.8 s** |

These are CI runner numbers (a virtual machine without a GPU), not measurements on a
desktop PC.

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

Run this on a real Windows 10 or 11 PC with the installer (or portable exe) from GitHub Actions.
Nothing here can be checked in the Linux container, and passing CI on a Windows Server runner
doesn't count as passing these. **None of these checks has been run yet**; record the result,
Windows version, display scaling, number of monitors and the PC's processor for each.

Check numbers stay the same as in earlier versions (W1–W90); W91–W100 are new in 0.4.0. They
are grouped by area below.

### Do these first (about 30 minutes)

These cover what automated tests can't: the real desktop, real mouse, real photos and the
installer. If any fails, the rest can wait.

1. **W1, W30, W32**: install, SmartScreen text, checksum
2. **W3, W4**: the sample cat has no box around it, and clicks next to it reach the desktop
3. **W9, W10**: click-through on and the recovery shortcut back
4. **W21, W23**: your own photo, offline, and the cut-out quality
5. **W38, W43**: a walking animation from your own video, and the pet living on the desktop
6. **W53, W57, W63**: Desktop Only, live wallpaper on and off
7. **W84**: backup and restore
8. **W89, W90**: portable mode, and upgrading over an earlier build keeps everything
9. **W91, W98**: a toy chase, and voice input to text

### 1. Essential installation

| # | Step | Expected | Result |
|---|---|---|---|
| W1 | Run the installer (not as administrator) | Installs per-user without an admin prompt; SmartScreen may warn because it is unsigned; Start menu and desktop shortcuts created | Not run |
| W2 | Open the app | Window opens with the cream theme; no console windows | Not run |
| W30 | Windows Security / SmartScreen when installing | Note any warning text. Do not turn protection off; use "More info → Run anyway" only if you trust the download (it is unsigned) | Not run |
| W32 | Check the installer's SHA-256 (`Get-FileHash`) against `SHA256SUMS.txt` in the artifact | They match | Not run |
| W12 | Close the main window | A one-time notification says the app is still running; the cat stays; the paw icon is in the tray (it may be in the overflow ^ area) | Not run |
| W13 | Tray icon → menu | Open, show/hide pet, click-through, keep on top, bring back, settings, help, quit all work | Not run |
| W14 | Quit, then start the app again | The cat comes back at the same place, size and opacity | Not run |
| W17 | Settings → **Start with Windows** on, then sign out and back in | The app starts; with **Start quietly** on, only the cat appears | Not run |
| W20 | Uninstall from Settings → Apps | Asks whether to delete your pets and settings; **No** keeps `%LOCALAPPDATA%\MyPetDesktop` | Not run |

### 2. Personalized pet creation

| # | Step | Expected | Result |
|---|---|---|---|
| W21 | Create My Pet → name your pet → add one of your own photos (JPG or PNG) by dragging it onto the drop area | Progress appears; within a minute or so the background is removed; no internet connection is needed (try with Wi-Fi off) | Not run |
| W22 | Add the same photo again, and a HEIC photo from a phone | Duplicate refused with a clear message; HEIC either works (with Microsoft's HEIF Image Extensions) or a clear explanation is shown | Not run |
| W23 | Check the cut-out on the light, dark and transparent backgrounds | Ears, whiskers, tail and paws are kept; little or no background left; no coloured halo | Not run |
| W24 | Edit → Edges: change softness and edge position; Touch up by hand: erase and restore, undo/redo, zoom with the wheel, hold Space to move; Save | Each change updates the cut-out; saved edits are kept after restarting the app | Not run |
| W25 | Edit → Crop on a photo with two animals or a small pet | Only the chosen part is used; with two animals, clicking one keeps or removes it | Not run |
| W26 | Note how long background removal takes for a typical phone photo, and Task Manager's CPU while it runs | For the performance report (CPU model and time) | Not run |
| W27 | Put the pet on the desktop with **Gentle breathing** | It breathes subtly; no box or border; idle CPU stays low (note it) | Not run |
| W29 | Delete your pet from its page | The pet, its window and `%LOCALAPPDATA%\MyPetDesktop\pets\<id>` are gone; **your original photo is still where it was** | Not run |
| W31 | Look at `%LOCALAPPDATA%\MyPetDesktop\logs\main.log` | No photo file names or folder paths from outside the app's data folder | Not run |

### 3. Desktop transparency and the pet window

| # | Step | Expected | Result |
|---|---|---|---|
| W3 | Home → **Try the sample pet** | The cat appears bottom-right, resting on the taskbar edge. **No rectangle, border, shadow or black box around it** | Not run |
| W5 | Drag the cat around, including onto a second monitor if you have one | Follows the mouse smoothly; can't go below the taskbar or off-screen | Not run |
| W6 | Hold Ctrl and scroll over the cat | Grows and shrinks; the feet stay put | Not run |
| W7 | Right-click the cat | Native menu: bigger/smaller/normal size, click-through, keep on top, reset position, hide, open, settings, quit | Not run |
| W8 | Settings → Opacity 50 % | The cat becomes see-through | Not run |
| W15 | Set display scaling to 150 % (or use a mixed-DPI setup), restart the app | The cat is sharp, correctly sized and inside the screen | Not run |
| W16 | Unplug or disable the monitor the cat is on | The cat moves to the main display | Not run |
| W18 | Show desktop (Win + D) | Note what happens to the cat (it is an always-on-top tool window, so it normally stays visible) | Not run |

### 4. Mouse click-through

| # | Step | Expected | Result |
|---|---|---|---|
| W4 | Click the desktop right next to the cat (on its transparent area) | The click reaches the desktop or the window underneath, and icons there can be selected | Not run |
| W9 | Turn on **Let clicks pass through pet** | Clicks on the cat itself now reach the window underneath; the cat can't be dragged | Not run |
| W10 | Press **Ctrl + Alt + Shift + P** | Click-through turns off, the cat is visible and back in the corner, and the app window opens | Not run |

### 5. Pet animations and behaviour

| # | Step | Expected | Result |
|---|---|---|---|
| W33 | Animation Studio → add a short video of your pet (MP4 from a phone, then a MOV from an iPhone) | It is copied and read; 12 preview images appear; your original video is unchanged | Not run |
| W34 | **Make an animation** → play the selection, set start and end with **Start here / End here**, choose 12 fps | The video plays inside the selection (or, for formats the built-in player can't show, preview images are shown with a note) and the frame count updates | Not run |
| W35 | With two animals in a video, use **Pick my pet** and click your pet | The animation follows the animal you picked | Not run |
| W36 | Wait for the animation; note the time and CPU (Task Manager) per frame | For the performance report; the app stays responsive and the job can be cancelled | Not run |
| W37 | **Check and approve**: try speed, size, ground line, trim, back-and-forth, mirrored view | The preview matches each change; the dashed line sits at the paws | Not run |
| W38 | **Looks good, use it** for *Walking*, put the pet on the desktop, then **Preview** walking under Behaviours | The pet plays the walk on the desktop, no box or border, then goes back to idle | Not run |
| W39 | Import an animated GIF or WebP and a sprite sheet of your own pet | Frames and timing are right; transparent ones stay transparent | Not run |
| W40 | Import a transparent WebM (if you have one) | Transparency is kept; a WebM without transparency is refused with advice to add it as a video | Not run |
| W41 | Remove the video from the studio | Animations made from it stay; the original on your computer is untouched | Not run |
| W42 | Leave a pet with several long animations on the desktop for an hour; note memory in Task Manager | Memory levels off (decoded frames are capped at about 192 MB per pet) | Not run |
| W43 | Put a pet with an approved walking animation on the desktop and wait a few minutes | It sits, stands, walks and so on by itself; when walking it faces the way it goes and stays above the taskbar | Not run |
| W44 | Hover over a walking pet, then drag it | It stops when the mouse is over it; while held it shows *Being picked up* (if it has that) and doesn't walk | Not run |
| W45 | Stroke the mouse back and forth over the pet; double-click it | Hearts float up; double-click plays jump/play if it has one; nothing happens with reactions off | Not run |
| W46 | Photo-only pet: wait; then turn on **Glide** | It never moves until gliding is on; then it slides and its page says gliding is simulated | Not run |
| W47 | Right-click a pet: try **Do something**, **Stay in one place**, **Follow my mouse**, **See-through**, **Move to display** | Each works; only things it has artwork for are listed | Not run |
| W48 | Leave the PC untouched for longer than **Away after** | Pets with sleeping artwork fall asleep and wake up when you move the mouse | Not run |
| W49 | Lock the screen (Win + L) and unlock; sleep and wake the PC | Pets are still and come back afterwards; nothing is stuck | Not run |
| W56 | Start a full-screen game or a full-screen video with a pet walking | Pet stops while it is full screen and resumes afterwards | Not run |
| W91 | Right-click a pet that has its own walking animation → **Play with a toy** → **Laser pointer**; then the ball, feather, toy mouse and butterfly | A drawn toy appears on that pet's monitor, inside the screen and above the taskbar; the pet runs or walks to it with its own animation and plays; the toy moves on; only one toy at a time | Not run |
| W92 | With a toy out, click and type in another app, and click the desktop where the toy is | Typing is never interrupted (the toy never takes focus) and clicks pass through the toy to what is underneath | Not run |
| W93 | Try a toy with a photo-only pet (no walking animation), and with **Stay in one place** | The pet turns to watch it and reacts with its own poses; it never slides or pretends to walk | Not run |
| W94 | With a toy out: start a focus session; separately open a full-screen video; separately pause pets from the tray | The toy is put away each time; the pet menu says why toys aren't available; **Put the toy away** in the menu or tray also works | Not run |

### 6. Multiple pets

| # | Step | Expected | Result |
|---|---|---|---|
| W28 | Put the sample cat and your pet on the desktop together; drag both | Both are independent; each remembers its own position and size | Not run |
| W50 | Put 5 pets on the desktop, then try a 6th | The 6th is refused with a clear message; the tray lists each pet and can hide one | Not run |
| W51 | At 125 % and 150 % display scaling, and with two monitors, let pets walk | They stay on their own display, don't drift in size, and remember where they stop | Not run |
| W52 | Note CPU and memory in Task Manager with 1 and with 3 pets walking around | For the performance report | Not run |

### 7. Desktop Only mode

| # | Step | Expected | Result |
|---|---|---|---|
| W11 | Turn off **Keep pet on top**, then open a maximised window | The window covers the cat | Not run |
| W53 | Turn on **Desktop only**; open several windows, maximise one, then minimise all (Win+D) | Pet hidden behind windows, visible on the desktop with icons, never above an app | Not run |
| W54 | With Desktop only on, click the pet and drag it | Can be petted and dragged on the bare desktop; goes back behind windows once another app is used | Not run |
| W55 | Restart Explorer (Task Manager → Windows Explorer → Restart) with Desktop only on | Pet stays behind windows afterwards | Not run |

### 8. Live wallpaper

| # | Step | Expected | Result |
|---|---|---|---|
| W57 | Wallpapers → add *Sunny meadow* → turn on **Live wallpaper** | The scene appears behind the desktop icons (icons stay clickable and on top); the taskbar stays visible; the pet stands above the taskbar | Not run |
| W58 | Stroke a wallpaper pet with the mouse over the bare desktop; click it | Hearts and *petted*; a click gets its attention; nothing happens while the mouse is over an app window | Not run |
| W59 | Add your own photo and an MP4 video as wallpapers, switch between them | Both show full screen; the video loops silently; CPU use stays reasonable (note it) | Not run |
| W60 | Two monitors with different scaling (e.g. 100 % and 150 %): a different wallpaper on each | Each fills its own monitor exactly, no gaps or overlap | Not run |
| W61 | Restart Windows Explorer with the live wallpaper on; sleep and wake the computer | The live wallpaper comes back by itself within a few seconds | Not run |
| W62 | **Set as Windows wallpaper** on a picture, then **Restore original wallpaper** | Windows shows that picture (also with MyPet closed); after Restore the original picture and its fit are back and the live wallpaper is off | Not run |
| W63 | Turn the live wallpaper off; quit MyPet with it on | The normal Windows wallpaper shows again, with no frozen frame left behind | Not run |

### 9. Backup and restore

| # | Step | Expected | Result |
|---|---|---|---|
| W82 | Export one of your real pets, copy the `.mypet` to another PC (or another Windows user) with MyPet and import it | The pet appears with its photos, animations, sounds and settings; it can go on the desktop | Not run |
| W83 | Import the same file again on the first PC | MyPet asks before adding it again; your pet is unchanged | Not run |
| W84 | Settings → **Make a backup…** to a USB stick; add a pet; **Restore from a backup…** → **Restore and restart** | MyPet restarts by itself with the backed-up pets; Settings says where the previous data is kept; that folder exists | Not run |
| W85 | Restore that backup on another PC | Pets and settings come back; the AI companion asks for keys again | Not run |

### 10. Portable mode

| # | Step | Expected | Result |
|---|---|---|---|
| W89 | Copy `MyPetDesktop-Portable-<version>-x64.exe` to a USB stick or a folder you own, run it, create a pet | A `MyPetDesktop-data` folder appears next to the exe with the pet in it; Settings has no **Start with Windows**; the installed copy (if any) does not see this pet | Not run |

### 11. Application upgrades

| # | Step | Expected | Result |
|---|---|---|---|
| W90 | With pets, wallpapers and reminders set up in 0.3.0 (or any earlier build), run the 0.4.0 installer over it | The installer updates the app in place; every pet, animation, wallpaper, reminder and setting is still there | Not run |

### 12. Optional AI functionality

| # | Step | Expected | Result |
|---|---|---|---|
| W73 | Install Ollama, `ollama pull llama3.2`, then AI Companion → on → Test connection → chat | A reply in the pet's voice; nothing in Windows' firewall log leaves the computer | Not run |
| W74 | Save a real Anthropic (or OpenAI) key, agree, send a message; then look in `%LOCALAPPDATA%\MyPetDesktop\secrets` and `logs\main.log` | A reply; the `.key` file doesn't contain the key in readable form; the log doesn't contain it | Not run |
| W75 | Sign in to Windows as another user and copy the `.key` file into their MyPet folder | Sending says the saved key can’t be read on this computer and asks you to add it again | Not run |
| W76 | With the companion on, right-click a pet → **Talk** | The AI Companion page opens with that pet chosen | Not run |
| W77 | Turn on **Read replies aloud** and chat | The reply is spoken by an installed Windows voice | Not run |
| W78 | Install ComfyUI with a model of your choice, start it, then Animation Studio → **Make an animation with AI** → **Check ComfyUI** | Its version and your graphics card are shown (or the CPU-only warning) | Not run |
| W79 | Export a workflow from ComfyUI with **Export (API)**, put `{{PET_IMAGE}}` in its LoadImage node (and `{{PROMPT}}` in the text), choose it, and make an animation | Progress moves through the steps; a new animation marked as made with AI appears, not used until approved; ComfyUI's own output folder has the same pictures | Not run |
| W80 | Start a long generation and press **Stop** | ComfyUI stops working on it (its queue is empty); MyPet says it was stopped | Not run |
| W81 | Approve the generated animation for a behaviour and put the pet on the desktop | It plays like any other animation; deleting it leaves the photo it was made from | Not run |
| W97 | AI Companion → **Voice input** → turn on → **Download** the small model | The dialog shows about 75 MB, the source (whisper.cpp model page) and MIT licence before downloading; progress, then **Downloaded**. Note the time it took | Not run |
| W98 | Press **Speak**, say a sentence, press **Stop** | Windows shows its microphone-in-use icon only while the red **Recording** label is shown; the text appears in the message box and is **not sent until you press Send**. Note how long the text took | Not run |
| W99 | Press **Speak**, then **Cancel**; then wait without pressing Speak; check Windows Settings → Privacy & security → Microphone → recent activity | Cancel discards it; MyPet uses the microphone only when you pressed Speak (never in the background) | Not run |
| W100 | Remove the speech model; turn voice input off | The Speak button disappears; the model file is gone from `%LOCALAPPDATA%\MyPetDesktop\speech\models` | Not run |

### 13. Advanced settings, activities and performance

| # | Step | Expected | Result |
|---|---|---|---|
| W64 | Activities → **Show a test message** with a pet on the desktop, while typing in Notepad | The bubble appears above the pet; typing in Notepad continues without interruption; Esc or × in the bubble closes it | Not run |
| W65 | Turn on **Drink some water**, set it to 5 minutes; stay at the computer, then step away for 10 minutes | The pet says it after 5 minutes at the computer; while you're away nothing appears; the count restarts when you're back | Not run |
| W66 | Take every pet off the desktop and show a test message | A Windows notification appears; clicking it opens Activities, where the message waits | Not run |
| W67 | Add a daily reminder a few minutes ahead, quit MyPet, start it again after the time | One "Missed at …" message | Not run |
| W68 | Start a focus session with a 5-minute focus time and let it finish | Pets are calm during it; at the end the pet offers a break; **Start break** in the bubble starts it; the tray item reads **Stop the focus timer** while it runs | Not run |
| W69 | A walking pet says something | The bubble follows the pet, stays on the screen near the edges, and appears below the pet if there's no room above | Not run |
| W70 | Settings → Pet care → Care mode; leave a pet on the desktop for a few hours | Needs go down slowly; the pet asks for water or food at most every two hours; Feed / Give water from its menu raise them; nothing bad happens | Not run |
| W71 | Right-click a pet: Pet, Feed, Give water, Play, Talk | It reacts (its own animation, or hearts); Talk shows a short phrase in a bubble | Not run |
| W72 | Add a short recording of your pet as its *Being petted* sound and pet it; then turn on quiet hours covering now | You hear it at the chosen volume; during quiet hours it stays silent | Not run |
| W95 | Pet and feed a pet, play with a toy, finish a task and a 5-minute focus session; then Activities → **Activity history** | Today's totals and the latest entries show them; **Show** and **Pet** filter; **Choose dates** works; no task texts or other apps appear | Not run |
| W96 | Turn off **Keep an activity history**, pet the pet, then **Clear history** | Nothing new is recorded while off; Clear asks first and empties the list | Not run |
| W86 | On a laptop, set **High**, then unplug it | The preset in effect shows Low (on battery); plugging in brings back High | Not run |
| W87 | With a walking video animation on the desktop, compare **Low** and **High** in Task Manager | Low uses less CPU; High looks smoother. Note the numbers in Settings for each | Not run |
| W88 | Help → **Make a diagnostic report…** → **Save report…** | The text file matches what was shown and contains no pet names, photo names or paths | Not run |
| W19 | Task Manager | Note idle CPU and memory with the cat showing (for the performance report) | Not run |
