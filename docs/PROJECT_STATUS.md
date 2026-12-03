# Project Status

_Last updated: 3 December 2026. Current phase: **Phase 0, design and technical planning**._

## Verified Complete

- Nothing has been implemented yet.

## In Progress

- Phase 0 proposal delivered for review: [`phase-0/design-proposal.html`](phase-0/design-proposal.html).
  It covers the app summary, reference analysis, stack, architecture, creation pipeline,
  database and storage, folder structure, five mockups (main app, Create a Pet wizard,
  Animation Studio, desktop pet, live wallpaper), limitations, free versus paid, hardware,
  the Phase 1 plan and the Phase 1 acceptance checklist.

## Pending

- Your approval of the Phase 0 design (Phase 1 does not start until then).
- Your answers to the five open decisions:
  1. Bundle the default background-removal model, or download it on first use.
  2. Permission to add a GitHub Actions Windows build and test workflow.
  3. Photos and videos of your pet, and where they should be stored (outside git by default).
  4. Whether to accept HEIC photos directly (adds an LGPL decoder).
  5. Whether to keep the working name, and the screenshot you meant to attach.

## Blocked

- **Reference site access:** fureverdock.com is blocked by this environment's network policy.
  The analysis uses search-indexed pages instead.
- **Reference screenshot:** not received. Please re-attach it.
- **Windows verification:** this environment is a Linux cloud container. Transparent windows,
  tray, click-through, DPI and multi-monitor behaviour can only be verified on a real
  Windows PC.

## Known Limitations (design-level)

- A single photo cannot produce realistic walking or running. Walking needs a video, an
  imported animation, or optional AI generation (Phase 3).
- Cut-out quality depends on the footage. Fine whiskers and fur may need manual touch-up.
- Mirrored walk cycles flip asymmetric markings.
- Desktop Only mode and live wallpaper depend on an undocumented Windows technique that
  changed in Windows 11 24H2, and may not work on every Windows build.
- Unsigned installers trigger Windows SmartScreen warnings.

The full list is in section 13 of the proposal.

## Next Action

Review the proposal, then reply with approval or changes, plus answers to the five decisions.
