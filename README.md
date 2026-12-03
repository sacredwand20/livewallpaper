# MyPet Desktop

A Windows desktop app that turns photos and videos of **your own pet** into a transparent,
interactive desktop companion. It works offline, needs no account and no paid AI service, and
keeps your photos on your computer.

The product name lives in one place, [`packages/shared-types/src/app-config.json`](packages/shared-types/src/app-config.json).
The app, the installer and the data folder all read it.

## Status

**Phase 1, milestone 1A (foundation): built and tested automatically. Not yet checked on a
real Windows PC.** Creating a pet from your own photo comes next, in milestone 1B.

What works in 1A:

- The main window, with Home, My Pets, Settings and Help.
- A bundled sample cat (a CC0 photo) that you can put on the desktop. It appears in a
  borderless, transparent window and can be dragged, resized and faded.
- Clicks on the transparent area around the pet go through to the desktop (Windows only).
- Click-through mode, "keep on top", show/hide, reset position, a tray icon and a recovery
  shortcut (Ctrl + Alt + Shift + P).
- Settings and pet positions are saved locally in SQLite and restored when you restart.

See [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md) for what has been verified and how, and
[`docs/DEVELOPMENT_ROADMAP.md`](docs/DEVELOPMENT_ROADMAP.md) for what comes next.

## Getting the Windows installer

Every change to the app runs the **Windows build** workflow in GitHub Actions. It produces
`MyPetDesktop-Setup-<version>-x64.exe` as a downloadable artifact. See
[`docs/INSTALLATION_GUIDE.md`](docs/INSTALLATION_GUIDE.md).

## Documentation

| Document | What it covers |
|---|---|
| [USER_GUIDE](docs/USER_GUIDE.md) | Using the app |
| [INSTALLATION_GUIDE](docs/INSTALLATION_GUIDE.md) | Installing, updating and uninstalling |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | How the app is built |
| [SECURITY](docs/SECURITY.md) | Privacy and security measures |
| [TESTING](docs/TESTING.md) | Automated tests, results and the manual Windows checklist |
| [ASSET_LICENSES](docs/ASSET_LICENSES.md) | Licences of the sample photo, model, fonts, icons and libraries |
| [PROJECT_STATUS](docs/PROJECT_STATUS.md) | Verified, in progress, pending, blocked |
| [DEVELOPMENT_ROADMAP](docs/DEVELOPMENT_ROADMAP.md) | Phases and milestones |
| [CHANGELOG](CHANGELOG.md) | Changes by version |
| [Phase 0 proposal](docs/phase-0/design-proposal.html) | The approved design, with mockups (open it in a browser) |

## Development

You only need this to work on the code. Using the app needs none of it.

Requirements: Node.js 22.12 or newer.

```bash
npm install
npm run dev          # start the app with hot reload
npm test             # unit tests (Vitest)
npm run typecheck
npm run build
npm run test:e2e     # UI tests that drive the real app (Playwright); build first
npm run dist:win     # Windows installer (run on Windows)
```

On Linux without a display, run the UI tests under `xvfb-run`. The data folder can be
redirected with `MYPET_DATA_DIR=/some/folder`, which is how the tests stay isolated.

Repository layout:

```
apps/desktop/            Electron app: main process, preloads, React UI, pet window
packages/shared-types/   App config, settings schema, IPC contract (zod)
packages/database/       SQLite migrations and repositories
packages/desktop-overlay/  Pet window geometry, alpha hit-testing, PNG header reader
assets/builtin-pets/     The CC0 sample pet
scripts/                 Developer tools (sample-pet cutout, icons)
docs/                    Documentation
```
