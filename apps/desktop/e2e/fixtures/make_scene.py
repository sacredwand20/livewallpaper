"""Write a SYNTHETIC test photo: the licensed sample cat cut-out pasted on a generated background.

No personal pet media is used. The cut-out is the bundled sample (see ASSET_LICENSES.md).
Usage: python make_scene.py <sample cutout.png> <output.jpg>
"""
import sys

import numpy as np
from PIL import Image


def main() -> None:
    cutout, out = sys.argv[1], sys.argv[2]
    width, height = 640, 480
    yy, xx = np.mgrid[0:height, 0:width]
    bg = np.dstack([(xx * 0.3 + 80) % 255, (yy * 0.4 + 120) % 255, np.full_like(xx, 150)]).astype(np.uint8)
    im = Image.fromarray(bg)
    cut = Image.open(cutout).convert("RGBA")
    im.paste(cut, (120, 140), cut)
    im.convert("RGB").save(out, quality=92)


if __name__ == "__main__":
    main()
