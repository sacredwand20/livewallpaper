# Furever Pet Desktop Companion

> Working name. The app name is configurable and should be changed before any public release
> (it is close to the reference product "FureverDock").

A Windows desktop app that turns photos and videos of **your own pet** into a transparent,
interactive desktop companion. It works offline, needs no account, and does not require a paid
AI subscription.

## Status

**Phase 0 (design and technical planning): awaiting approval.** No production code has been
written yet.

- Design proposal with mockups: [`docs/phase-0/design-proposal.html`](docs/phase-0/design-proposal.html)
  (open it in a browser)
- Progress tracking: [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)
- Phases: [`docs/DEVELOPMENT_ROADMAP.md`](docs/DEVELOPMENT_ROADMAP.md)

## Planned stack

Electron, TypeScript, React, Tailwind CSS and Vite (electron-vite) for the app. PixiJS for pet
rendering. A Python processing worker (OpenCV, Pillow, ONNX Runtime, rembg), frozen with
PyInstaller and run on demand. Bundled FFmpeg. SQLite (better-sqlite3). electron-builder for
the NSIS installer and portable exe. Vitest, Playwright and pytest for tests.

The remaining required documents (ARCHITECTURE, INSTALLATION_GUIDE, USER_GUIDE, SECURITY,
TESTING, ASSET_LICENSES, CHANGELOG) will be created at the start of Phase 1, once the design
is approved.
