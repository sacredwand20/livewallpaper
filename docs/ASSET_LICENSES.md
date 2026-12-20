# Asset and Dependency Licences

Everything shipped with the app is listed here with its licence and source. Personal pet
media is never committed to the repository.

## Bundled media

| Asset | Licence | Source and notes |
|---|---|---|
| Synthetic test photo (`apps/desktop/e2e/fixtures/make_scene.py`, generated at test time, never committed) | CC0 (derived from the sample below) | The sample cat cut-out pasted onto a generated colour gradient, so that background removal can be tested without personal media. |
| Sample pet "Chelsea" (`assets/builtin-pets/sample-chelsea/cutout.png`) | **CC0 1.0** | Photo of Chelsea the cat by Stefan van der Walt, shipped with scikit-image 0.26.0 as `skimage/data/chelsea.png`. Its documented licence: *"No copyright restrictions. CC0 by the photographer (Stefan van der Walt)."* Source SHA-256 `596aa1e7…c4651e8c4bb`. Background removed with birefnet-general-lite, cropped, and the photographer's left and top crop edges softened. Rebuilt by `scripts/prepare-sample-pet.py`. |
| App and tray icons (`apps/desktop/build`, `apps/desktop/resources`) | Project's own | Drawn by `scripts/make-icons.py` (Pillow). |

The sample photo is a close-up of a cat's face, so it can't show walking. Searches for
openly licensed full-body animal photos and videos found nothing usable that this
development environment could download. Most image hosts are blocked here, and the other
candidates had unclear licences, so they were not used.

## Background-removal model (bundled in the installer)

| Model | Licence | Status |
|---|---|---|
| **birefnet-general-lite** (BiRefNet, Zheng Peng et al., Swin-V1-Tiny backbone), ONNX export distributed by the rembg project | **MIT** (BiRefNet repository) | **Bundled** in `resources/models/`. 224,005,088 bytes, SHA-256 `5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333`, checked at build time (`scripts/prepare-runtime.mjs`) and again by the worker before first use. |
| rembg (the library) | MIT | **Not bundled.** The worker runs the same model with ONNX Runtime directly and reproduces rembg's pre- and post-processing, which avoids rembg's large dependency tree (numba, scipy, scikit-image, pymatting). |
| U²-Net (`u2net`, `u2netp`) | Apache-2.0 | Not used. |
| BRIA RMBG-2.0 (rembg's newer default) | CC BY-NC 4.0, commercial use needs a paid agreement | **Excluded.** The app never selects or downloads it. |
| DIS / IS-Net weights | Code is Apache-2.0; the weights' licence is not separately stated | Not used. |

## Processing runtime (bundled in the installer)

The Windows installer contains a private Python runtime used only by the processing worker.
Each package's own licence files ship with it, in `resources/python/Lib/site-packages/*.dist-info/`.
Versions and SHA-256 hashes are pinned in `apps/desktop/runtime.lock.json` and
`services/worker/requirements.lock`.

| Component | Version | Licence | Notes |
|---|---|---|---|
| CPython (python-build-standalone build) | 3.13.18 (release 20261124) | PSF-2.0; CPython's standard library also bundles third-party libraries under their own permissive licences (for example OpenSSL, Apache-2.0) | CPython's licence text ships in the runtime folder. Test suites, Tk, IDLE, headers and pip are removed after installing the packages. |
| NumPy | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 | |
| ONNX Runtime | 1.29.0 | MIT | CPU inference only. |
| opencv-python-headless | 4.14.0.94 | Apache-2.0 | **Includes FFmpeg under LGPL-2.1**, as a separate DLL that can be replaced; used here to decode videos. The headless wheel contains no Qt. The project's `LICENSE-3RD-PARTY.txt` ships alongside. FFmpeg source: https://ffmpeg.org/download.html, build details at https://github.com/opencv/opencv-python. |
| Pillow | 13.0.0 | MIT-CMU | Bundles libjpeg-turbo, libpng, libtiff, libwebp, zlib, FreeType, Little CMS, OpenJPEG, HarfBuzz and others, all under permissive licences (listed in Pillow's licence file). |
| flatbuffers | 25.12.19 | Apache-2.0 | ONNX Runtime dependency. |
| packaging | 26.3 | Apache-2.0 OR BSD-2-Clause | ONNX Runtime dependency. |
| protobuf | 7.36.1 | BSD-3-Clause | ONNX Runtime dependency. |
| pywhispercpp (whisper.cpp, ggml) | 1.5.1 (whisper.cpp 1.8.5) | MIT | Offline speech to text for optional voice input. Only its compiled module is used; its optional downloader dependencies (requests, tqdm, platformdirs) are not installed. |

## Speech models (optional download, not bundled)

Voice input needs a whisper model, downloaded only when the user presses **Download** in AI
Companion → Voice input (the dialog shows the size, the source and the licence). They are not in
the installer and not in this repository.

| Model | File | Size | Licence | Source | Check |
|---|---|---|---|---|---|
| Small and fast | `ggml-tiny.bin` | 75 MiB | MIT (OpenAI Whisper weights), converted by whisper.cpp (MIT) | https://huggingface.co/ggerganov/whisper.cpp | SHA-1 `bd577a113a864445d4c299885e0cb97d4ba92b5f` |
| More accurate | `ggml-base.bin` | 142 MiB | MIT, as above | as above | SHA-1 `465707469ff3a37a2b9b8d8f89f2f99de7299dac` |

The SHA-1 values are the ones whisper.cpp publishes in `models/README.md`; a download that doesn't
match is deleted and never loaded. Vosk (Apache-2.0) was considered too; whisper.cpp was chosen
because its binding has hash-pinnable Windows wheels for the bundled Python and needs no extra
runtime. Neither model host can be reached from the development container, so the real download
is exercised in Windows CI, not locally.

**HEIC photos:** pillow-heif is **not** bundled. Its binary wheels include the x265 encoder, which
makes them GPL-2.0 (confirmed from the wheel's `LICENSES_bundled.txt`). On Windows, HEIC photos are
decoded with Windows' own codec when Microsoft's HEIF Image Extensions are installed. Otherwise
the app explains how to convert the photo to JPG.

## Fonts and icons

| Item | Licence |
|---|---|
| Poppins (via @fontsource/poppins 5.3.0), bundled locally | SIL Open Font License 1.1 |
| Lucide icons (lucide-react 1.87.0) | ISC |

## Runtime libraries (shipped in the app)

| Library | Version | Licence |
|---|---|---|
| Electron (includes Chromium and Node.js) | 45.6.0 | MIT (Chromium's notices are in `LICENSES.chromium.html` in the install folder) |
| React, React DOM | 19.3.1 | MIT |
| PixiJS | 8.23.0 | MIT |
| better-sqlite3 (includes SQLite, public domain) | 13.2.0 | MIT |
| zod | 4.6.7 | MIT |
| @anthropic-ai/sdk (used only when the user picks Anthropic for the AI companion) | 1.16.0 | Apache-2.0 |
| yazl (writes pet packages and backups) | 3.3.1 | MIT |
| yauzl (reads them), with its dependency pend 1.2.0 | 3.4.0 | MIT |
| buffer-crc32 (yazl dependency) | 1.0.0 | MIT |
| Tailwind CSS (build-time; the generated CSS ships) | 4.3.5 | MIT |

## Build and test tools (not shipped)

electron-vite 6.0.0 (MIT), electron-builder 26.18.0 (MIT), Vite 8.4.1 (MIT), TypeScript 6.0.3
(Apache-2.0), Vitest 5.1.2 (MIT), Playwright 1.65.2 (Apache-2.0).pytest 9.1.1 (MIT) for the worker tests; python-build-standalone and the wheels above are
downloaded by `scripts/prepare-runtime.mjs` at build time only.
