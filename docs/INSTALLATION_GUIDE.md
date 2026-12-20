# Installation Guide

MyPet Desktop runs on **Windows 10 and 11 (64-bit)**. You don't need administrator rights, a
Microsoft account, Python, FFmpeg or any other software.

> **Version 0.4.0.** The installer includes everything the app needs on your computer: a private
> Python runtime, the processing worker, the BiRefNet background-removal model and the Windows
> desktop helper, so nothing is downloaded after installing (the only optional download is the
> speech model for voice input, 75 or 142 MB, and only when you ask for it). It is large (about
> 370 MB), mostly because of the background-removal model. It has passed automated tests on a Windows CI runner but has **not yet
> been checked by hand on a real PC** (see TESTING.md, manual checklist).

## Download

1. Open the link to the final build in [PROJECT_STATUS.md](PROJECT_STATUS.md) (or the pull
   request), or go to the repository's **Actions → Windows build** and open the most recent run
   with a green tick. Artifacts are kept for 14 days; after that, re-run the workflow.
2. Check the run's commit matches the one you expect (it is also in `BUILD-INFO.txt`).
3. Under **Artifacts**, download `MyPetDesktop-Windows-x64-…`. GitHub delivers it as a
   `.zip` file, and you need to be signed in to GitHub to download it.
4. Unzip it. Inside are:
   - `MyPetDesktop-Setup-<version>-x64.exe`: the installer (recommended);
   - `MyPetDesktop-Portable-<version>-x64.exe`: the same app as one file, no installation;
   - `SHA256SUMS.txt`: the checksums of both;
   - `BUILD-INFO.txt`: the version, the exact commit, the build run and time;
   - `THIRD-PARTY-NOTICES.md`: licences of everything bundled (also inside the app);
   - `runtime-manifest.json`: versions and hashes of the bundled runtime and model.
5. Optional, to check the download: in PowerShell run
   `Get-FileHash .\MyPetDesktop-Setup-<version>-x64.exe` and compare the hash with
   `SHA256SUMS.txt` (lower and upper case don't matter).

## Install

1. Double-click `MyPetDesktop-Setup-<version>-x64.exe`.
2. **Windows SmartScreen** may say "Windows protected your PC" because the installer isn't
   code-signed. If you trust where you downloaded it from (and the hash matches), click
   **More info**, then **Run anyway**. Don't turn SmartScreen or Windows Security off.
3. Choose the install folder (the default is fine) and finish. The app starts.

The app installs for your Windows user only (by default under `%LOCALAPPDATA%\Programs`).

## Portable version

`MyPetDesktop-Portable-<version>-x64.exe` runs without installing. Put it in a folder of its own
(for example on a USB stick) and double-click it; SmartScreen warns as above.

- Its pets and settings are kept in a `MyPetDesktop-data` folder **next to the .exe**, not in
  `%LOCALAPPDATA%`. Moving the folder with the .exe moves your pets with it.
- Each start unpacks the app to a temporary folder first, so it starts more slowly than the
  installed app (it is a large file).
- **Start with Windows** isn't available in the portable version.
- To move pets between the portable and installed versions, use a backup or pet packages
  (Settings → Backup and restore; Export / Import a pet).

## Your data

Pets, photos and settings are stored in `%LOCALAPPDATA%\MyPetDesktop`. **Settings → Privacy and
data → Open data folder** opens it. To keep a copy, use **Settings → Backup and restore → Make a
backup…**; one file holds everything (except saved API keys).

## Update

Install the newer version over the old one (close MyPet first, or let the installer close it).
Your pets and settings are kept. If the pet library needs upgrading, the app first saves a copy
in `MyPetDesktop\backups`. Making a backup first (Settings → Backup and restore) is still a good
idea. The portable version is updated by replacing the .exe; keep `MyPetDesktop-data` next to it.

## Uninstall

**Settings → Apps → Installed apps → MyPet Desktop → Uninstall.** The uninstaller asks whether to
delete your pets, photos and settings too. Choose **No** to keep them, for example if you plan
to reinstall. Your original photos and videos elsewhere on your computer are never touched. The
portable version has no uninstaller: delete the .exe, and `MyPetDesktop-data` if you don't need
your pets any more.

## Troubleshooting

See [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
