# Changelog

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
