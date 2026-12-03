# Project Status

_Last updated: 3 December 2026. Current phase: **Phase 1**, milestone **1A (Foundation)**:
built, with automated tests passing on Linux. Waiting for the first Windows CI run and the
manual Windows check._

## Verified Complete

**Automated verification only, in a Linux container** (details and the full list in
[TESTING.md](TESTING.md)). Nothing below has been checked on a real Windows PC yet.

- Phase 0 design: **approved** on 3 December 2026.
- 1A monorepo and toolchain, pinned versions: typecheck and build pass.
- Local database: migrations, backup before upgrade, settings recovery, pets and placement
  (unit tests).
- Pet window geometry, multi-monitor resolution, alpha hit-testing and PNG checks (unit tests).
- Asset protocol path guard against 19 hostile URL patterns (unit tests).
- In the running app (UI tests): first-run state; the sample pet appears in a transparent,
  frameless, always-on-top window resting on the work-area edge; live resizing, opacity and
  "keep on top"; position, size and settings survive a restart; reset position; Ctrl + scroll
  resizing; hide/show; click-through mode; the app keeps running when the main window closes;
  renderer isolation, IPC validation, protocol refusal and navigation blocking.
- Packaged Linux build starts, opens its database with the bundled SQLite binary, and makes no
  outbound network connections (checked by hand).

## In Progress

- **Milestone 1A, Windows verification:** the `Windows build` workflow (tests on
  `windows-latest` plus the installer artifact) runs on this push. Results will be added to
  [TESTING.md](TESTING.md).
- **Manual Windows checklist** W1–W20 in [TESTING.md](TESTING.md): needs you, on your PC.

## Pending

- **1B Photo pet:** Create My Pet wizard, photo import (HEIC via pillow-heif if its LGPL
  decoders are acceptable for bundling, otherwise conversion instructions), local background
  removal with birefnet-general-lite in a Python worker, manual touch-up, preview, activate,
  breathing animation, saved profiles that can be upgraded later.
- **1C Video animation**, **1D Desktop interaction**, **1E Installer and testing**, as in
  [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md).

## Blocked

- **Reference screenshot:** your FureverDock screenshot has not arrived in either message.
  Nothing in 1A depends on it.
- **Windows-only behaviour** can't be verified in this Linux container: transparency on the
  real desktop, per-pixel click-through, tray, DPI scaling, multi-monitor, start with Windows,
  and the installer and uninstaller. It is covered by the Windows CI run (partly) and the
  manual checklist.
- **Openly licensed full-body animal photos and videos:** the image hosts that offer them are
  unreachable from this development environment, and other candidates had unclear licences.
  The only sample is a CC0 face close-up, so walking and video features (1C/1D) will need
  either test clips you are happy to supply (kept outside git), or approval to fetch
  CC0/CC-BY clips from a site such as Wikimedia Commons.

## Known Limitations

- **Linux** (development only): clicks on the transparent area around the pet don't pass
  through, because Electron can only forward mouse events on Windows and macOS.
- Under Xvfb (no compositor), the transparency of the pet window on a real desktop can't be
  photographed. The tests check the window's own pixels instead.
- **Desktop only mode** is Phase 4. It is shown but disabled.
- **Start with Windows** works only in the installed app, not in development builds.
- **The sample pet** is a face close-up cropped by the photographer, so it looks like the
  cat peeking up from the taskbar rather than standing.
- **The installer is not code-signed**, so SmartScreen will warn. Signing needs a paid
  certificate (your approval required).
- Moving the pet between monitors with different scaling can have Electron sizing quirks on
  Windows (checklist W15).
- Phase 1 shows one pet at a time. The data model already allows more.

## Next Action

1. Check the first `Windows build` run (GitHub → Actions) and record its results.
2. You: optionally download the installer artifact and run the manual checklist (W1–W20).
3. Start **milestone 1B (Photo pet)**.
