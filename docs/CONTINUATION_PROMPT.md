# Continuation prompt

Paste this into a new session if the current one ends. The authoritative status, evidence and
next task are in [PROJECT_STATUS.md](PROJECT_STATUS.md); test evidence is in [TESTING.md](TESTING.md).

---

Continue **MyPet Desktop** in `sacredwand20/livewallpaper` on branch
`claude/beautiful-maxwell-ks88ug`. Do not restart the project, do not repeat completed planning,
and do not ask for approval of routine work. Version 0.4.0 is complete: personalised photo and
video pets, behaviour engine, toys and laser pointer, Desktop Only mode and live wallpaper,
reminders, focus timer, tasks, activity history, optional pet care, sounds, optional AI companion
(Ollama, Anthropic, OpenAI) with offline voice input (whisper.cpp), optional ComfyUI animation,
pet packages, backup and restore, diagnostics, performance presets, installer and portable build.
`main` was created at the Phase 0 baseline commit `2410522` and a pull request from the
development branch into `main` is open for review: do not merge it, do not change the default
branch, and do not publish a release without my separate approval.

What remains is the manual checklist W1–W100 in TESTING.md, which I run on my PC. When I report a
failed check (its number, what happened, Windows version, scaling, monitors), find the root cause,
fix it with a test where possible, push, confirm the Windows CI run, and update PROJECT_STATUS and
TESTING (keeping manual results separate from automated ones).

Rules that always apply: start from the latest commit and read PROJECT_STATUS.md first; no fake
or placeholder features presented as done; no fabricated tests, screenshots or benchmarks; never
commit personal media, credentials or private data; no paid services, paid API calls or code
signing without my approval; no telemetry; secure Electron settings are never weakened for tests;
another animal's artwork is never used for my pet; never claim CI equals a real PC; commit with
the session's trailer lines and push with retries.

Next task: the one named under "Continuation Point" in PROJECT_STATUS.md.
