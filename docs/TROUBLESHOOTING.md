# Troubleshooting

Most problems can be fixed from inside the app. When asking someone for help, **Help → Make a
diagnostic report…** gives them versions, hardware and settings without your pets' names, photos
or file paths; you see all of it before saving, and it is never sent anywhere by itself.

Your data folder is `%LOCALAPPDATA%\MyPetDesktop` (installed app) or `MyPetDesktop-data` next to
the .exe (portable). **Settings → Privacy and data → Open data folder** opens it.

## Installing and starting

| Problem | What to do |
|---|---|
| "Windows protected your PC" | The app isn't code-signed. If you downloaded it from this project's GitHub Actions and the SHA-256 matches `SHA256SUMS.txt`, click **More info → Run anyway**. Don't turn SmartScreen or Windows Security off. |
| Security software removed or blocked a file | Restore it from quarantine or allow MyPet Desktop, then reinstall. Your pets are kept. |
| "This pet library was saved by a newer version" | Install the latest version. Nothing was changed. |
| "The pet library could not be opened" | Restart the computer. If it keeps happening, the automatic copies made before each upgrade are in `backups`; a backup you made can be restored once the app starts (move the `db` folder aside first, keeping it). |
| The portable version starts slowly | It unpacks itself every time it starts. The installed version starts faster. |

## The pet on the desktop

| Problem | What to do |
|---|---|
| The pet disappeared, is off-screen or can't be clicked | Press **Ctrl + Alt + Shift + P**. If another app uses that shortcut, use the tray icon: **Bring pets back**. |
| No tray icon | Click the **^** arrow next to the clock; Windows hides new tray icons there. You can drag it out. |
| Clicks next to the pet don't reach the desktop | That works on Windows (and macOS) only. To let clicks pass through the pet itself, turn on **Let clicks pass through pet**; turn it off again to drag the pet. |
| The pet covers a game or a full-screen video | Turn on **Hold still during full-screen apps and games** (Settings → Pet activity), or **Desktop only** to keep pets behind windows. |
| The pet doesn't walk | Photo pets don't really walk: add a video of your pet walking in the Animation Studio and use it for *Walking*. Also check **Pets do things on their own** and the pet's own **Walk around** setting. |
| The pet looks blurry on a high-DPI screen | Use a larger, sharper photo; check Windows display scaling and restart the app. |
| The app uses too much of the computer | Settings → Performance → **Low**, and **Use Low on battery**. The line below shows what MyPet uses right now. Fewer pets on the desktop also helps. |

## Photos, videos and animations

| Problem | What to do |
|---|---|
| The background wasn't removed well | Use a photo where your pet is sharp and fully visible against a plain background. Then **Edit**: edge softness and position, the erase/restore brush, crop, or choose another animal if several were found. |
| HEIC photos can't be opened | Install Microsoft's free **HEIF Image Extensions** from the Microsoft Store, or convert the photo to JPG (Photos app → Save as). |
| A video's preview is black but the animation is made | The built-in player can't play that format (for example HEVC without Windows' codec); the preview images are shown instead and the animation still works. |
| Making an animation takes a long time | Each frame's background is removed on your processor. Shorter clips and a lower frame rate are faster; you can cancel. |
| An AI-made animation doesn't look like my pet | Delete it. The result depends on the model and workflow you use in ComfyUI; MyPet never uses it until you approve it. |
| "Couldn’t reach ComfyUI. Is it running on this computer?" | Start ComfyUI and check the address in Animation Studio → Make an animation with AI (only addresses on this computer are allowed). |

## AI Companion

| Problem | What to do |
|---|---|
| "Couldn’t reach Ollama. Is it running on this computer?" | Start Ollama, download a model (`ollama pull llama3.2`), then **Test connection**. |
| "The saved key can’t be read on this computer" | Keys are protected for your Windows account only; after moving to another PC or user, save the key again. |
| "…didn’t accept the key" | Check the key with the provider; a new key may be needed. Replies are charged to your own account with them. |
| Online providers aren't offered on Linux | They need a system keyring to protect keys; without one, use Ollama. |
| No **Speak** button | Turn on AI Companion → Voice input and download a speech model; the button appears under the message box once the chat is ready. |
| "MyPet wasn't allowed to use the microphone" | Windows Settings → Privacy & security → Microphone: turn on **Microphone access** and **Let desktop apps access your microphone**. MyPet only uses it after you press Speak. |
| "No words were heard" | Speak a little closer to the microphone, check the input device in Windows sound settings, or choose your language instead of **Detect automatically**. |
| The speech model download fails or "didn't match its published checksum" | Check the internet connection and try again later; a download that doesn't match is deleted, never used. |
| The recognised text is wrong | Edit it before pressing Send, or download **More accurate** (142 MB). |

## Toys and activity history

| Problem | What to do |
|---|---|
| **Play with a toy** is greyed out | The menu says why: pets are paused, a full-screen app is open, focus time or quiet hours are on, or the computer is locked. Toys come back when that ends. |
| The pet doesn't chase the toy | Only pets with their own walking animation run after it; photo-only pets (and pets set to **Stay in one place**) watch it instead. Add a walking video in the Animation Studio. |
| The activity history is empty | Check **Keep an activity history** is on and the dates chosen; entries older than **Keep entries for** are removed. |

## Backups and pet packages

| Problem | What to do |
|---|---|
| "This file isn't a MyPet archive or is damaged" | Only `.mypet` and `.mypetbackup` files made by MyPet can be opened. Copy the file again; if it was changed after it was made, it is refused on purpose. |
| "Already in your pets?" when importing | That pet (or one with exactly the same photos and videos) is already there. Choose **Add as a separate pet** to keep both, or cancel. Nothing is ever replaced. |
| After a restore, I want my previous pets back | They're in `backups\before-restore-<date>` in the data folder. Make a backup of the current state first, then ask for help: that folder holds the previous library and files exactly as they were. |
| Saved API keys are gone after a restore on another PC | Keys aren't in backups; add them again in AI Companion. |

## Live wallpaper (Windows)

| Problem | What to do |
|---|---|
| "Couldn't place the wallpaper" | Windows didn't allow the window into the desktop's wallpaper layer. Restart Explorer or the computer and try again. MyPet never puts a window over your apps instead. |
| My old wallpaper didn't come back | Wallpapers → **Restore original** sets the Windows wallpaper MyPet saved when you first used it. |
| The wallpaper stopped moving | It pauses on battery (if chosen), while the screen is locked, and while a full-screen app is in front. |

## Logs

`logs\main.log` in the data folder (rotated at 1 MB, 3 kept). Your home folder is replaced by `~`
in it, and the diagnostic report removes file paths. It is never sent anywhere.
