# Architecture

This describes what exists after milestone 1A. Parts planned for later milestones are marked.
The full target design is in [`phase-0/design-proposal.html`](phase-0/design-proposal.html).

## Overview

```
┌──────────────────────── Electron main process (Node) ────────────────────────┐
│ index.ts      startup, single instance, data folder, sandbox, protocol       │
│ controller.ts wires windows, tray, shortcut, IPC; applies settings changes   │
│ services/     SettingsService, PetService (SQLite via @mypet/database)       │
│ windows/      MainWindowController, PetWindowManager                         │
│ protocol.ts   mypet-asset:// (read-only, path-guarded image server)          │
│ security.ts   navigation/window-open/permission/download blocking            │
└──────────┬───────────────────────────────────────────────┬──────────────────┘
           │ typed IPC (zod-validated, sender-checked)      │
┌──────────▼─────────────┐                     ┌────────────▼────────────────┐
│ Main window            │                     │ Pet window (one per pet)    │
│ preload/app.ts → mypet │                     │ preload/pet.ts → petHost    │
│ React + Tailwind UI    │                     │ PixiJS sprite, alpha mask   │
└────────────────────────┘                     └─────────────────────────────┘
```

Planned later: a Python processing worker (rembg/ONNX Runtime, OpenCV, Pillow) started on demand
for 1B/1C, and bundled FFmpeg for 1C.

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
- Size: the pet is drawn 180 px tall at 100 % (aspect ratio kept, clamped to 1:3–3:1), with a
  12 px margin at the top and sides. Scale ranges from 25 % to 300 %.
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
  pets/                per-pet media (from milestone 1B)
  logs/main.log        local log, rotated at 1 MB, 3 kept; never sent anywhere
  electron/            Chromium profile data (moved here with app.setPath('userData'))
```

Schema v1: `pets`, `pet_placement` (one row per pet: active flag, display key, anchor,
scale, opacity) and `settings` (one JSON row per section, each validated and merged
field-by-field with defaults, so one bad value never resets everything). A database written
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
