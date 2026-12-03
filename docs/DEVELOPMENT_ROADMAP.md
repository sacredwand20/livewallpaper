# Development Roadmap

Phases are completed one at a time. Each ends with a demo, test results and a status update,
and the next phase starts only after approval.

| Phase | Focus | Status |
|---|---|---|
| 0 | Design and technical planning | Awaiting approval |
| 1 | Personalised desktop pet MVP | Not started |
| 2 | Advanced behaviour, personality, multiple pets | Not started |
| 3 | Advanced creation, optional AI generation, pet packages | Not started |
| 4 | Interactive live wallpaper, Desktop Only mode | Not started |
| 5 | AI companion and productivity | Not started |
| 6 | Production packaging and final testing | Not started |

## Phase 1 milestones (proposed)

1. **Foundation:** monorepo, secure Electron shell, typed IPC, SQLite with migrations,
   path-guarded storage, logging, tray, recovery shortcut, CI including a Windows build.
2. **Desktop pet runtime:** transparent pet window, PixiJS atlas player, state machine with
   fallbacks, wander loop, drag, resize, opacity, saved position, work-area edges, alpha
   hit-test click-through, display modes, native context menu, speech bubble.
   Includes the window-strategy spike.
3. **Processing worker:** Python JSON-RPC worker, FFmpeg probe, proxy and frame extraction,
   detection and selection, local segmentation, refinement, normalisation and stabilisation,
   loop finder, atlas builder, pytest suite, PyInstaller build on Windows.
4. **Create a Pet wizard:** all eight steps, with resumable drafts.
5. **My Pets, Animation Studio, Home:** editing, replacing clips, manual imports.
6. **Packaging, docs, demo:** NSIS installer and portable exe, a keep-or-remove-data
   uninstaller, all required docs, measured performance, and a demo with your own pet.

The full plan and the acceptance checklist are in sections 16 and 17 of
[`phase-0/design-proposal.html`](phase-0/design-proposal.html).
