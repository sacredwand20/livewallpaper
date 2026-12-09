# Changelog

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
