# Installation Guide

MyPet Desktop runs on **Windows 10 and 11 (64-bit)**. You don't need administrator rights, a
Microsoft account, Python, FFmpeg or any other software.

> **Current state (milestone 1A):** the installer is an early foundation build. It shows the
> sample cat on your desktop; creating a pet from your own photos arrives in milestone 1B. The
> final installer, with the background-removal engine included, is milestone 1E.

## Download

1. Open the repository on GitHub and go to **Actions → Windows build**.
2. Open the most recent run with a green tick.
3. Under **Artifacts**, download `MyPetDesktop-Windows-x64-…`. GitHub delivers it as a
   `.zip` file, and you need to be signed in to GitHub to download it.
4. Unzip it. Inside is `MyPetDesktop-Setup-<version>-x64.exe`.

## Install

1. Double-click `MyPetDesktop-Setup-<version>-x64.exe`.
2. **Windows SmartScreen** may say "Windows protected your PC" because the installer isn't
   code-signed yet. Click **More info**, then **Run anyway**.
3. Choose the install folder (the default is fine) and finish. The app starts.

The app installs for your Windows user only (by default under `%LOCALAPPDATA%\Programs`).

## Your data

Pets, photos and settings are stored in `%LOCALAPPDATA%\MyPetDesktop`. **Settings → Privacy and
data → Open data folder** opens it. Back up that folder to keep your pets.

## Update

Install the newer version over the old one. Your pets and settings are kept. If the pet
library needs upgrading, the app first saves a copy in `MyPetDesktop\backups`.

## Uninstall

**Settings → Apps → Installed apps → MyPet Desktop → Uninstall.** The uninstaller asks whether to
delete your pets, photos and settings too. Choose **No** to keep them, for example if you plan
to reinstall.

## Troubleshooting

- **The pet disappeared or is stuck:** press **Ctrl + Alt + Shift + P**.
- **No tray icon:** click the **^** arrow next to the clock. Windows hides new tray icons there.
- **The app says the pet library was saved by a newer version:** install the latest version.
  Nothing was changed.
- **Logs:** `%LOCALAPPDATA%\MyPetDesktop\logs\main.log`. Nothing is sent anywhere; share it only
  if you choose to.
