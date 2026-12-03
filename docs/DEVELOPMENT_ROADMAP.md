# Development Roadmap

Phases are completed one at a time. Each ends with test results and a status update. Phase 2
starts only after Phase 1 is complete and approved.

| Phase | Focus | Status |
|---|---|---|
| 0 | Design and technical planning | **Approved** (3 December 2026) |
| 1 | Personalised desktop pet MVP | **In progress** (milestone 1A built) |
| 2 | Advanced behaviour, personality, multiple pets at once | Not started |
| 3 | Advanced creation, optional AI generation, pet packages | Not started |
| 4 | Interactive live wallpaper, Desktop Only mode | Not started |
| 5 | AI companion and productivity | Not started |
| 6 | Production packaging and final testing | Not started |

## Phase 1 milestones (approved order)

| Milestone | Scope | Status |
|---|---|---|
| **1A Foundation** | Electron/React/TypeScript/Tailwind setup, main UI, local database, transparent desktop pet window, system tray, dragging and resizing, display settings, saved preferences | Built; automated tests pass; manual Windows check pending |
| **1B Photo pet** | Create My Pet wizard, photo upload (HEIC if a suitably licensed decoder is available), local automatic background removal, manual touch-up, preview, save and activate, basic photo animation (breathing, simulated movement clearly labelled), saved profiles that can be upgraded with more media later | Next |
| **1C Video animation** | Video upload, trim, frame extraction, background removal, stabilisation, optimisation, assigning clips to actions, playback | Not started |
| **1D Desktop interaction** | Autonomous movement, screen-edge detection, mouse reactions, right-click menu actions, idle behaviour, walk/sit/sleep when the clips exist, click-through refinements, recovery | Not started |
| **1E Installer and testing** | Bundled runtimes (Python worker, FFmpeg) and the approved model, x64 installer from GitHub Actions, full automated test run, manual Windows testing checklist | Not started |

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
