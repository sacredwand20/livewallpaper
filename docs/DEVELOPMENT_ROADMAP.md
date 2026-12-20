# Development Roadmap

Each priority ended with test results and a status update in PROJECT_STATUS.md.

| Phase | Focus | Status |
|---|---|---|
| 0 | Design and technical planning | **Approved** (3 December 2026) |
| 1 | Complete application (the authorised priorities P1–P6 below, which brought the planned phases 2–6 forward) | **Built (0.4.0)**, automated tests pass on Linux and Windows CI; manual Windows checklist (W1–W100) and PR review pending |
| Final delivery | Remaining features (toys and laser pointer, activity history, offline voice input), UI, security and licence review, `main` branch and pull request | **Done** (20 December 2026); see PROJECT_STATUS |

On 16 December 2026 the scope of the planned phases 2–6 was authorised as part of Phase 1, in
this order:

| Priority | Scope | Status |
|---|---|---|
| P1 | Your own pet from photos: wizard, local background removal, touch-up, photo pet on the desktop | Built; Windows CI passes |
| P2 | Real movement from videos: Animation Studio, imports, animation engine | Built; Windows CI passes |
| P3 | Behaviour engine, interactions, personality and routines, several pets, menus | Built; Windows CI passes |
| P4 | Desktop Only mode, interactive live wallpaper, restore original wallpaper | Built; Windows CI passes |
| P5 | Reminders, focus timer, tasks, speech bubbles, pet care, sounds, AI companion, optional AI animation | Built; Windows CI passes |
| P6 | Pet packages, backup and restore, performance presets, diagnostics, portable build, documentation | Built; Windows CI passes |
| Final | Toys and laser pointer, activity history, offline voice input (whisper.cpp), UI review fixes, licence notices in the app | Built; Windows CI passes (speech verified with a real model) |

Not done: more open-licensed sample pets and wallpapers (blocked: media hosts unreachable from the
development environment). Next steps are yours: the manual checklist, reviewing the pull request,
and decisions on code signing and a public release.

### Original Phase 1 milestones (1A–1E, for reference)

| Milestone | Scope | Status |
|---|---|---|
| **1A Foundation** | Electron/React/TypeScript/Tailwind setup, main UI, local database, transparent desktop pet window, system tray, dragging and resizing, display settings, saved preferences | Built (1A) |
| **1B Photo pet** | Create My Pet wizard, photo upload (HEIC if a suitably licensed decoder is available), local automatic background removal, manual touch-up, preview, save and activate, basic photo animation (breathing, simulated movement clearly labelled), saved profiles that can be upgraded with more media later | Built (P1) |
| **1C Video animation** | Video upload, trim, frame extraction, background removal, stabilisation, optimisation, assigning clips to actions, playback | Built (P2) |
| **1D Desktop interaction** | Autonomous movement, screen-edge detection, mouse reactions, right-click menu actions, idle behaviour, walk/sit/sleep when the clips exist, click-through refinements, recovery | Built (P3) |
| **1E Installer and testing** | Bundled runtimes (Python worker, FFmpeg) and the approved model, x64 installer from GitHub Actions, full automated test run, manual Windows testing checklist | Built (installer, portable exe, W1–W100) |

The full Phase 1 plan and acceptance checklist are in sections 16 and 17 of
[`phase-0/design-proposal.html`](phase-0/design-proposal.html). Where that document's
original six-step milestone list differs from the table above, the table above wins: it is
the order approved on 3 December 2026.

## Decisions recorded at approval

1. **Background-removal model:** bundled in the installer after a licence check. Chosen:
   `birefnet-general-lite` (BiRefNet, MIT). rembg's newer default, BRIA RMBG-2.0, is excluded
   because commercial use needs a paid agreement.
2. **GitHub Actions:** allowed for Windows builds, tests and installers. Minutes are kept low
   (path filters, cancel-in-progress). No paid services.
3. **Media for development:** the user's own pet media is not needed and is never committed.
   Development uses openly licensed samples.
4. **HEIC:** supported in 1B if a compatible, suitably licensed decoder is available;
   otherwise the app explains how to convert.
5. **Name:** MyPet Desktop, configurable in one file.
