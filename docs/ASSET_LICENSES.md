# Asset and Dependency Licences

Everything shipped with the app is listed here with its licence and source. Personal pet
media is never committed to the repository.

## Bundled media

| Asset | Licence | Source and notes |
|---|---|---|
| Sample pet "Chelsea" (`assets/builtin-pets/sample-chelsea/cutout.png`) | **CC0 1.0** | Photo of Chelsea the cat by Stefan van der Walt, shipped with scikit-image 0.26.0 as `skimage/data/chelsea.png`. Its documented licence: *"No copyright restrictions. CC0 by the photographer (Stefan van der Walt)."* Source SHA-256 `596aa1e7…c4651e8c4bb`. Background removed with birefnet-general-lite, cropped, and the photographer's left and top crop edges softened. Rebuilt by `scripts/prepare-sample-pet.py`. |
| App and tray icons (`apps/desktop/build`, `apps/desktop/resources`) | Project's own | Drawn by `scripts/make-icons.py` (Pillow). |

The sample photo is a close-up of a cat's face, so it can't show walking. Searches for
openly licensed full-body animal photos and videos found nothing usable that this
development environment could download. Most image hosts are blocked here, and the other
candidates had unclear licences, so they were not used.

## Background-removal model (to be bundled in milestone 1E)

| Model | Licence | Status |
|---|---|---|
| **birefnet-general-lite** (BiRefNet, Zheng Peng et al.), ONNX export distributed by rembg | **MIT** (BiRefNet repository) | **Chosen.** 224,005,088 bytes, SHA-256 `5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333`. Used during development to make the sample cutout; not in the 1A installer yet. |
| rembg (the library) | MIT | Will be used by the Python worker from 1B. |
| U²-Net (`u2net`, `u2netp`) | Apache-2.0 | Possible smaller fallback. |
| BRIA RMBG-2.0 (rembg's newer default) | CC BY-NC 4.0, commercial use needs a paid agreement | **Excluded.** The app never selects or downloads it. |
| DIS / IS-Net weights | Code is Apache-2.0; the weights' licence is not separately stated | Not used. |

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
| Tailwind CSS (build-time; the generated CSS ships) | 4.3.5 | MIT |

## Build and test tools (not shipped)

electron-vite 6.0.0 (MIT), electron-builder 26.18.0 (MIT), Vite 8.4.1 (MIT), TypeScript 6.0.3
(Apache-2.0), Vitest 5.1.2 (MIT), Playwright 1.65.2 (Apache-2.0).

Planned for later milestones, with licences to be checked before inclusion: FFmpeg (LGPL
build), OpenCV, Pillow, ONNX Runtime, and pillow-heif for HEIC (it bundles libheif and libde265,
both LGPL).
