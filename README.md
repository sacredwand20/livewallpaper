# MyPet Desktop

A Windows desktop app that turns photos and videos of **your own pet** into a transparent,
interactive desktop companion. It works offline, needs no account and no paid AI service, and
keeps your photos on your computer.

The product name lives in one place, [`packages/shared-types/src/app-config.json`](packages/shared-types/src/app-config.json).
The app, the installer and the data folder all read it.

## Status

**Version 0.4.0: every requested feature is built and passes the automated tests on Linux and on
a Windows CI runner (final build commit `7e82dfe`). It has not yet been checked by hand on a real
Windows PC, so it isn't a verified production release yet**: the manual
checklist is in [`docs/TESTING.md`](docs/TESTING.md), and
[`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) lists every requirement with its evidence.

What it does:

- **Your own pet, not a cartoon.** Create My Pet removes the background from your photos **on
  your computer** (BiRefNet, no upload). Fix the cut-out by hand. Photo pets show gentle
  simulated breathing, and the app says so.
- **Real movement from your videos.** The Animation Studio turns parts of your videos (or GIF,
  APNG, WebP, transparent WebM, frame images) into animations you approve and assign to walking,
  sitting, sleeping and more. A pet only ever uses its own artwork.
- **A pet that lives on the desktop:** it wanders, naps when you're away, reacts to petting,
  follows a daily routine and has a personality. Up to 5 pets, a right-click menu, a tray icon.
- **Desktop Only mode and live wallpaper (Windows):** pets behind your windows, or in an
  interactive wallpaper scene placed in the desktop's wallpaper layer, with **Restore original**.
- **Toys and a laser pointer** your pets chase with their own animations (photo-only pets
  watch instead).
- **Reminders, focus timer and tasks** said by your pet in a speech bubble; an optional local
  **activity history**; optional, gentle pet care; your own pet sounds.
- **Optional AI:** chat with your pet through Ollama on your computer, or Anthropic/OpenAI with
  your own key (saved with Windows' protection, nothing sent until you agree); **offline voice
  input** (push-to-talk, whisper.cpp, you check the text before it's sent); make animations with a
  ComfyUI you run yourself. The app works fully without any AI.
- **Backups, pet packages, performance presets and a diagnostic report.** No account, no
  tracking, works offline.

## Getting the Windows installer
## Getting the Windows installer

Every change to the app runs the **Windows build** workflow in GitHub Actions. It produces
`MyPetDesktop-Setup-<version>-x64.exe` (installer), `MyPetDesktop-Portable-<version>-x64.exe`
(single file, no installation), `SHA256SUMS.txt`, `BUILD-INFO.txt` (version, commit, build run),
`THIRD-PARTY-NOTICES.md` and `runtime-manifest.json` as a downloadable artifact (kept 14 days;
sign in to GitHub to download). The pull request and PROJECT_STATUS link the final one. They are **not code-signed**, so Windows SmartScreen warns. See
[`docs/INSTALLATION_GUIDE.md`](docs/INSTALLATION_GUIDE.md).

## Documentation

| Document | What it covers |
|---|---|
| [USER_GUIDE](docs/USER_GUIDE.md) | Using the app |
| [INSTALLATION_GUIDE](docs/INSTALLATION_GUIDE.md) | Installing, updating and uninstalling |
| [TROUBLESHOOTING](docs/TROUBLESHOOTING.md) | Fixing common problems |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | How the app is built |
| [SECURITY](docs/SECURITY.md) | Privacy and security measures |
| [TESTING](docs/TESTING.md) | Automated tests, results and the manual Windows checklist |
| [ASSET_LICENSES](docs/ASSET_LICENSES.md) | Licences of the sample photo, model, fonts, icons and libraries |
| [PROJECT_STATUS](docs/PROJECT_STATUS.md) | Every feature and requirement with its status and evidence |
| [DEVELOPMENT_ROADMAP](docs/DEVELOPMENT_ROADMAP.md) | Phases and milestones |
| [CHANGELOG](CHANGELOG.md) | Changes by version |
| [Phase 0 proposal](docs/phase-0/design-proposal.html) | The approved design, with mockups (open it in a browser) |

## Development

You only need this to work on the code. Using the app needs none of it.

Requirements: Node.js 22.12 or newer, and Python 3.13 for the processing worker.

```bash
npm install
npm run dev          # start the app with hot reload
npm test             # unit tests (Vitest)
npm run typecheck
npm run build
npm run test:e2e     # UI tests that drive the real app (Playwright); build first
npm run dist:win     # Windows installer and portable build (run on Windows): prepares the bundled runtime first

# Processing worker
python -m pip install --require-hashes --only-binary=:all: --no-deps -r services/worker/requirements.lock
node apps/desktop/scripts/prepare-runtime.mjs --model-only   # model → ~/.cache/mypet-models (SHA-256 checked)
```

On Linux without a display, run the UI tests under `xvfb-run`. The data folder can be
redirected with `MYPET_DATA_DIR=/some/folder`, which is how the tests stay isolated.

Repository layout:

```
apps/desktop/            Electron app: main process, preloads, React UI, pet window
packages/shared-types/   App config, settings schema, IPC contract (zod)
packages/database/       SQLite migrations and repositories
packages/desktop-overlay/  Pet window geometry, alpha hit-testing, PNG header reader, visual model
services/worker/         Python processing worker (background removal, video, imports, speech to text) + pytest
apps/desktop/native/     Windows desktop helper (Desktop Only mode, live wallpaper), C#
assets/builtin-pets/     The CC0 sample pet
scripts/                 Developer tools (sample-pet cutout, icons)
docs/                    Documentation
```
