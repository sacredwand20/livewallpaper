# Project Status

_Last updated: 20 December 2026. Version **0.4.0**. Final build commit **`7e82dfe`**
(`7e82dfe…` in full below). Everything that can be built and checked automatically is done and
passes on Linux and on the Windows CI runner. **No check has been run by hand on a real Windows
PC yet** (the manual checklist W1–W100 in [TESTING.md](TESTING.md)), so this is not yet a
verified production release. A pull request into `main` is open for review and not merged._

## Status labels

| Label | Meaning |
|---|---|
| **Verified Complete** | Built, and its automated tests pass on Linux and on the Windows CI runner. Never means a real-PC check |
| **Implemented, Manual Verification Pending** | Built and automatically tested, but the part that matters (real desktop, real mouse, your photos, real hardware or a real provider) needs the manual checklist |
| **Partially Implemented** | Some of the requirement is built; the rest is listed |
| **Pending** | Not built |
| **Blocked** | Can't be done from here; reason given |
| **Optional** | Off by default or needs something the user installs or pays for |
| **Known Limitation** | A deliberate or unavoidable limit, documented |

## Final automated verification (commit `7e82dfe`)

Final build commit: `7e82dfea83889578f54f770a6189bf4fc952dc5a`, version 0.4.0. Every result below comes from GitHub Actions on 20 December 2026. None of it comes from a real PC.

| Check | Result |
|---|---|
| Windows build ([run 50597744304](https://github.com/sacredwand20/livewallpaper/actions/runs/50597744304), `windows-latest`) | Success |
| Linux CI ([run 50597744375](https://github.com/sacredwand20/livewallpaper/actions/runs/50597744375)) | Success |
| Pull request CI ([run 50597747994](https://github.com/sacredwand20/livewallpaper/actions/runs/50597747994)) | Success |
| Unit tests on Windows | 208 passed, 1 skipped (209 in 24 files) |
| UI tests on Windows (Electron, bundled runtime) | 24 passed, 1 skipped (the screenshot-review spec) in 3.8 min |
| Desktop helper smoke test | 7/7 replies |
| Background-removal runtime smoke test | Passed before packaging (14.3 s) and inside the packaged app (13.9 s), model load included |
| Offline voice input (whisper.cpp, `ggml-tiny.bin`, SHA-1 checked) | A Windows speech-synthesis voice said "Please remind me to feed the cat at 6 o'clock." and the bundled runtime heard it exactly: 3.4 s of audio in 0.8 s |
| Licence notices | Inside the packaged app at `resources\licenses\THIRD-PARTY-NOTICES.md` (the build fails if they're missing) |
| Performance on the CI runner, idle pet | Low 5.6% CPU / 501 MB, Balanced 10.5% / 500 MB, High 10.1% / 477 MB (virtual machine, not a real PC) |

**Download:** [MyPetDesktop-Windows-x64-7e82dfe… (artifact 17354487893)](https://github.com/sacredwand20/livewallpaper/actions/runs/50597744304/artifacts/17354487893). Downloading it needs a GitHub sign-in, and it expires on 3 January 2027. The zip is 723,292,002 bytes, with SHA-256 `9fcfeae7d1696d4e2a7acdd39c137a70d5c0e2912295123e5c1daa7369a338cd`.

| File | Size (bytes) | SHA-256 |
|---|---|---|
| `MyPetDesktop-Setup-0.4.0-x64.exe` | 373,526,525 | `5330e60a3b07551dc11a7ffb16599b9754dedc4da7a9185e6c3ad9eedb6f228d` |
| `MyPetDesktop-Portable-0.4.0-x64.exe` | 349,682,859 | `53bdbf81ce5432d4812ca9b41c3e2b152932cf88a1bf237f6faa75fb9884d8e8` |

The zip also contains `SHA256SUMS.txt`, `BUILD-INFO.txt`, `THIRD-PARTY-NOTICES.md` and `runtime-manifest.json`. Both exes are **unsigned**.

## Feature status

| Area | Status | Evidence |
|---|---|---|
| Installer (NSIS, per-user, unsigned) and portable exe | Implemented, Manual Verification Pending | Built by Windows CI with SHA-256; W1, W20, W30, W32, W89 |
| Personalized pet creation from your photos (local background removal, editor, HEIC via Windows) | Implemented, Manual Verification Pending | `create-pet.spec.ts` with the real model on Linux and Windows CI; your photos: W21–W29 |
| Transparent desktop pet window, drag, resize, opacity, tray, recovery shortcut | Implemented, Manual Verification Pending | `app.spec.ts` (window pixel alpha check); on a real desktop: W3–W10 |
| Click-through (around the pet and the full mode) | Implemented, Manual Verification Pending | Windows only by design; W4, W9, W10 |
| Real animations from your videos (Animation Studio) | Implemented, Manual Verification Pending | `studio.spec.ts` with synthetic clips; your videos: W33–W42 |
| Behaviour engine, personality, routines, naps, reactions | Verified Complete (feel: W43–W49) | unit tests and `behavior.spec.ts` |
| Toys and laser pointer | Implemented, Manual Verification Pending | `playground.test.ts`, engine tests, `toys.spec.ts`; W91–W94 |
| Multiple pets (up to 5) | Implemented, Manual Verification Pending | W28, W50–W52 |
| Desktop Only mode | Implemented, Manual Verification Pending | `windows-desktop.spec.ts` on Windows CI reads the real stacking order; W53–W55 |
| Live wallpaper and Windows wallpaper restore | Implemented, Manual Verification Pending | `windows-desktop.spec.ts` (WorkerW/Progman) and `wallpaper.spec.ts`; W57–W63 |
| Reminders, tasks, focus timer, speech bubbles | Verified Complete (W64–W69) | `activities.spec.ts`, unit tests |
| Activity history | Verified Complete (W95–W96) | `history-service.test.ts`, `activities.spec.ts` |
| Optional pet care (no punishment) | Optional, Verified Complete (W70–W71) | care tests |
| Sounds (your own only) | Verified Complete (W72) | `behavior.spec.ts` |
| Backup, restore, pet packages (incl. Windows-made packages) | Verified Complete on Linux and Windows CI (real PCs: W82–W85) | `backup.spec.ts`, 9 unit tests |
| Upgrades keep pets | Implemented, Manual Verification Pending | Migrations v1→v8 tested with backup before upgrade; installer over an older build: W90 |
| Performance presets, battery saver, usage readout | Implemented, Manual Verification Pending | `performance.spec.ts`; Linux readings only (not a real PC); W86–W87 |
| Diagnostic report | Verified Complete (W88) | `diagnostics.test.ts`, `performance.spec.ts` |
| AI companion: Ollama | Optional, Implemented, Manual Verification Pending | Stand-in server only; real Ollama: W73 |
| AI companion: Anthropic / OpenAI | Optional, needs your own key (paid by you), Manual Verification Pending | Stand-in servers only, official SDK for Anthropic; no paid call was made; W74–W77 |
| Voice input (offline, push-to-talk) | Optional, Verified Complete on Windows CI with a real model; Manual Verification Pending for a real microphone | Windows CI transcribed a Windows-voice sentence correctly and through the app UI; W97–W100 |
| Read replies aloud | Optional, Implemented, Manual Verification Pending | Windows voices; W77 |
| AI animation generation (ComfyUI) | Optional, needs your own ComfyUI, model and GPU; Manual Verification Pending | Stand-in ComfyUI only; no real model run; W78–W81 |

### What is simulated, real, or needs something from you

| Thing | In automated tests | Needs |
|---|---|---|
| Background removal | **Real** model (BiRefNet, bundled) on Linux and Windows CI | Nothing; works offline |
| Speech to text | **Real** whisper.cpp with the real tiny model on Windows CI | A one-time 75 MB download you start |
| Ollama chat | Stand-in server | Ollama installed by you (free, local) |
| Anthropic / OpenAI chat | Stand-in servers | Your API key; each message is charged to you; **no paid call was made in development** |
| ComfyUI generation | Stand-in server returning synthetic frames | ComfyUI, a model and usually a GPU, set up by you |
| Desktop transparency, clicks through to icons, tray, DPI, monitors | CI virtual display and window-pixel checks | A real PC: the manual checklist |

The app works fully without any AI: AI features are off by default and nothing else depends on
them.

## Pending

- Nothing implementable remains from the request. Open items need a real PC (below) or your
  decisions (code signing, merging the pull request, a production release).

## Blocked

- **Additional open-licensed sample pets and wallpapers:** the media hosts (Wikimedia Commons,
  Pexels, Pixabay, Openverse) can't be reached from this environment, so no new photos or videos
  were added. Wallpapers are five scenes drawn by the app; toys are drawn by the app.
- **Speech model download from the development container:** huggingface.co isn't reachable here,
  so the real model was exercised on Windows CI instead.

## Manual Verification Pending

All of W1–W100 in [TESTING.md](TESTING.md), starting with the "Do these first" list there. In
particular: no box around the pet and clicks reaching the desktop (W3, W4), your own photos and
videos (W21–W38), Desktop Only and live wallpaper on a real desktop (W53–W63), backup and restore
between PCs (W82–W85), portable mode (W89), upgrading over an earlier build (W90), toys on a real
desktop (W91–W94) and voice input with a real microphone (W97–W100).

## Known Limitations

- **Unsigned installer and portable exe:** SmartScreen warns. Signing needs a paid certificate
  (your approval required). Users should not turn off Windows security; "More info → Run anyway"
  only if they trust the download.
- **Fullscreen detection, Desktop Only, live wallpaper, click-through around the pet** work on
  Windows only. Live wallpaper uses the long-standing WorkerW/Progman technique; the app checks the
  result and never falls back to a window over your apps.
- **Photo pets don't walk.** Their movement is simulated and labelled; real movement comes from
  your videos. With toys they watch and react, never pretend to walk.
- **Making animations is slow on a CPU** (every frame is processed locally).
- **Clip preview** uses Chromium's player; formats it can't play show preview images instead.
- **Transparent WebM** only (VP8/VP9 alpha); frame images and WebMs aren't kept after import.
- **Installer size** about 372 MB, mainly the bundled model, ONNX Runtime and OpenCV. The
  portable exe unpacks itself on each start, so it starts slower.
- **HEIC** needs Microsoft's HEIF Image Extensions (pillow-heif is GPL in binary form).
- **Voice input** needs a one-time model download (75 or 142 MB) from the whisper.cpp model page;
  accuracy depends on the model, the microphone and the language.
- **Online AI providers** can't be used where the OS can't protect saved keys (Linux without a
  keyring) and are charged to your own account.
- **AI animation generation** quality depends entirely on the user's ComfyUI model; results wait
  for approval. Only ComfyUI is supported.
- **Start with Windows** works only in the installed app (not the portable exe).
- **Linux** is for development only.
- **CI is not a real PC:** Windows CI runs on Windows Server with synthetic input on a virtual
  display. Its results don't replace the manual checklist.
- **No project licence file:** the repository has no LICENSE for MyPet's own code; that's your
  decision. Third-party licences are in [ASSET_LICENSES.md](ASSET_LICENSES.md) and ship with the app.

## Requirements checklist (sections 1–41)

Against "MYPET DESKTOP: COMPLETE APPLICATION DEVELOPMENT AND FINAL DELIVERY", reconciled with the
final delivery request. Labels as in the table at the top: **VC** Verified Complete · **IMV**
Implemented, Manual Verification Pending · **PI** Partially Implemented · **P** Pending · **B**
Blocked · **O** Optional · **KL** Known Limitation.

| § | Requirement | Status | Evidence / notes |
|---|---|---|---|
| 1–3 | Project information, authorisation, continue existing work | VC | One continuous branch from Phase 0; no restart |
| 4 | Primary objective: the user's real pet, not a generic one | IMV | Pets are built only from the user's own media; the sample cat is labelled. Look-alike quality on your photos: W23 |
| 5 | Approved stack | VC | Electron, React, TypeScript, Tailwind, SQLite, PixiJS, Python worker; ARCHITECTURE.md. whisper.cpp added for optional voice input (documented) |
| 6 | Simple installation and 10-step flow | IMV | `create-pet.spec.ts` covers create → photo → cut-out → preview → activate; real install: W1–W5 |
| 7 | Personalised pet creation (profile, several photos/videos, upgrade later) | VC | `create-pet.spec.ts`, `studio.spec.ts`, pet-service tests |
| 8 | Photo processing, local background removal, manual correction, HEIC | VC, KL | Bundled BiRefNet (MIT); editor tested; HEIC through Windows' codec (W22) |
| 9 | Photo-only companion (breathing, simulated movement labelled) | VC, KL | Movement labelled as simulated |
| 10 | Realistic video-based animation | IMV | Synthetic clips in tests (open animal videos: B); your videos: W33–W38 |
| 11 | Animation Studio (approve, assign, import, delete keeps originals) | VC | `studio.spec.ts` on Linux and Windows CI |
| 12 | Animation and behaviour engine | VC | unit tests, `behavior.spec.ts`, `toys.spec.ts` |
| 13 | Natural autonomous behaviour | IMV | Feel on a real desktop: W42–W52 |
| 14 | Personality and daily routines | VC | unit and UI tests |
| 15 | Multiple pets | IMV | W28, W50–W52 |
| 16 | Windows desktop integration | IMV | `windows-desktop.spec.ts` on Windows CI; W4–W11, W15–W16, W18, W51, W53–W56 |
| 17 | Interactive live wallpaper, restore original | IMV, KL | Windows only; W57–W63 |
| 18 | Optional AI-assisted animation | O, IMV, KL | Stand-in ComfyUI only; W78–W81 |
| 19 | Mouse interaction, context menu, **virtual laser pointer and toys** | IMV | Toys and laser built in 0.4.0 (`toys.spec.ts`); W91–W94 |
| 20 | AI companion, keys in OS storage, consent, **voice input** | O, IMV | Stand-in servers; voice input offline with whisper.cpp, real model verified on Windows CI; W73–W77, W97–W100 |
| 21 | Productivity, **activity history** | VC | Activity history built in 0.4.0; W64–W69, W95–W96 |
| 22 | Optional pet care, no punishment | O, VC | W70–W71 |
| 23 | Sound | VC | W72 |
| 24 | Built-in pet and wallpaper library | PI, B | Chelsea sample (CC0), five drawn scenes, five drawn toys. More open-licensed media: B |
| 25 | Complete user interface | VC | Every page reviewed from real screenshots in light and dark themes and two window sizes; fixes in 0.4.0 |
| 26 | System tray and lifecycle | IMV | W12–W14, W17 |
| 27 | Database and local storage | VC | Migrations v1→v8, integrity checks, backup before upgrade |
| 28 | Backup, import and export | VC, IMV | `backup.spec.ts` passes on Windows CI (packages made on Windows import correctly); real PCs: W82–W85 |
| 29 | Performance and resource optimisation | IMV | Presets and readout; Linux readings only; W52, W86–W87 |
| 30 | Security and privacy | VC | SECURITY.md; no telemetry; microphone gate tests; npm audit 0 vulnerabilities |
| 31 | Licensing and dependency compliance | VC | ASSET_LICENSES.md, shipped as THIRD-PARTY-NOTICES.md in the app and the artifact |
| 32 | Windows installer and distribution | IMV, KL | Installer and portable exe with SHA-256 and build info from CI; unsigned |
| 33 | GitHub workflow and source control | VC | `main` created at the Phase 0 baseline; PR open into `main`, not merged; default branch unchanged |
| 34 | Comprehensive testing | VC, IMV | 209 unit, 39 worker, 24 UI tests; manual W1–W100 |
| 35 | Error handling and diagnostics | VC | Diagnostic report, log redaction, TROUBLESHOOTING.md |
| 36 | Documentation | VC | All documents updated for 0.4.0 |
| 37 | Continuous development rules | VC | Pushed per milestone; continuation prompt current |
| 38 | Final acceptance (35 steps) | IMV | All steps built; each needs your check on a real PC (W1–W100). Upgrade: W90; uninstall: W20 |
| 39 | Final deliverables | VC, IMV | Source, CI artifacts, docs, tests, PR |
| 40 | Session continuity | VC | CONTINUATION_PROMPT.md |
| 41 | Final execution | VC | This delivery; manual checks remain |

## Continuation Point

Development is complete for 0.4.0. What remains is yours: run the manual checklist (start with
"Do these first" in TESTING.md), review and decide on the pull request, and decide on code
signing and any public release. If a manual check fails, start a session with
[CONTINUATION_PROMPT.md](CONTINUATION_PROMPT.md) and the check's number and result.
