"""Build the bundled sample pet from a CC0 photo (developer tool, not used by the app at runtime).

The source photo is "Chelsea the cat" from scikit-image 0.26.0 (skimage/data/chelsea.png).
Its documented licence: "No copyright restrictions. CC0 by the photographer (Stefan van der Walt)."

Usage:
    python scripts/prepare-sample-pet.py <path/to/chelsea.png>

Requires Pillow, rembg and onnxruntime, and the birefnet-general-lite model (MIT licence) in
rembg's model folder (U2NET_HOME). This script deliberately never uses BRIA RMBG models, which
are not licensed for commercial use.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SOURCE_SHA256 = "596aa1e7cb875eb79f437e310381d26b338a81c2da23439704a73c4651e8c4bb"
MODEL = "birefnet-general-lite"
KEY = "sample-chelsea"
OUT_DIR = Path(__file__).resolve().parent.parent / "assets" / "builtin-pets" / KEY
# The photo is a close-up cropped by the photographer on the left and top. Fade those hard
# crop edges a little so the cutout does not end in a ruler-straight line. The bottom edge is
# kept straight: it rests on the taskbar.
FEATHER_PX = 10


def feather_edges(alpha: Image.Image, px: int) -> Image.Image:
    """Fade alpha linearly to zero over `px` pixels at the left and top borders."""
    a = np.asarray(alpha, dtype=np.float32)
    h, w = a.shape
    ramp = np.minimum(np.arange(1, px + 1, dtype=np.float32) / (px + 1), 1.0)
    a[:, :px] *= ramp[None, : min(px, w)]
    a[:px, :] *= ramp[: min(px, h), None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), mode="L")


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    src = Path(sys.argv[1])
    digest = hashlib.sha256(src.read_bytes()).hexdigest()
    if digest != SOURCE_SHA256:
        print(f"Unexpected source file (sha256 {digest}). Use chelsea.png from scikit-image 0.26.0.")
        return 1

    from rembg import new_session, remove  # imported late so --help works without rembg

    photo = Image.open(src).convert("RGB")
    cut = remove(photo, session=new_session(MODEL))
    alpha = cut.getchannel("A").filter(ImageFilter.GaussianBlur(0.6))
    alpha = feather_edges(alpha, FEATHER_PX)
    cut.putalpha(alpha)
    bbox = alpha.point(lambda a: 255 if a > 8 else 0).getbbox()
    if bbox:
        cut = cut.crop(bbox)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    cut.save(OUT_DIR / "cutout.png", optimize=True)
    manifest = {
        "key": KEY,
        "name": "Chelsea (sample)",
        "species": "cat",
        "image": "cutout.png",
        "note": "Sample photo, CC0. A close-up, so only her face and chest are in the picture.",
        "credit": "Photo of Chelsea the cat by Stefan van der Walt, from scikit-image. Background removed with BiRefNet (MIT).",
        "license": "CC0-1.0",
        "sourceUrl": "https://github.com/scikit-image/scikit-image/blob/v0.26.0/skimage/data/chelsea.png",
    }
    (OUT_DIR / "pet.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    (OUT_DIR / "LICENSE.txt").write_text(
        "Chelsea the cat — sample pet bundled with the app.\n\n"
        "Source: scikit-image 0.26.0, skimage/data/chelsea.png\n"
        f"Source SHA-256: {SOURCE_SHA256}\n"
        'Licence as documented by scikit-image: "No copyright restrictions. CC0 by the photographer\n'
        '(Stefan van der Walt)." https://creativecommons.org/publicdomain/zero/1.0/\n\n'
        f"Changes: background removed with the {MODEL} model (BiRefNet, MIT licence) via rembg (MIT),\n"
        "cropped to the subject, and the photographer's left and top crop edges softened.\n",
        encoding="utf-8",
    )
    print(f"Wrote {OUT_DIR} ({cut.size[0]}x{cut.size[1]})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
