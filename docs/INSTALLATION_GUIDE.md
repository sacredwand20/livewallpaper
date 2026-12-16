# Installation Guide

MyPet Desktop runs on **Windows 10 and 11 (64-bit)**. You don't need administrator rights, a
Microsoft account, Python, FFmpeg or any other software.

> **Current state (P1):** the installer creates pets from your own photos. It includes the
> background-removal engine (a private Python runtime, the processing worker and the BiRefNet
> model), so nothing is downloaded after installing. Videos and real animation come in a later
> update. The installer is large (several hundred MB) mostly because of the model.

## Download

1. Open the repository on GitHub and go to **Actions → Windows build**.
2. Open the most recent run with a green tick.
3. Under **Artifacts**, download `MyPetDesktop-Windows-x64-…`. GitHub delivers it as a
   `.zip` file, and you need to be signed in to GitHub to download it.
4. Unzip it. Inside are `MyPetDesktop-Setup-<version>-x64.exe` and `SHA256SUMS.txt`.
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
- **"The background removal model is missing":** a file of the installation is damaged or
  was removed (for example by security software). Reinstall; your pets are kept.
- **Background removal is slow:** it runs on your processor, so older or low-power PCs take
  longer (up to a minute or so per photo). Other apps keep working meanwhile.
- **Logs:** `%LOCALAPPDATA%\MyPetDesktop\logs\main.log`. Nothing is sent anywhere; share it only
  if you choose to.
