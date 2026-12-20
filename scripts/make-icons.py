"""Draw the app and tray icons (developer tool). Requires Pillow.

Writes:
  apps/desktop/build/icon.ico, icon.png   installer / executable icon
  apps/desktop/resources/icon.png         window icon
  apps/desktop/resources/tray.ico, tray.png
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "apps" / "desktop" / "build"
RES = ROOT / "apps" / "desktop" / "resources"

BROWN = (152, 90, 42, 255)  # --accent (light theme)
CREAM = (251, 246, 239, 255)  # --bg (light theme)


def paw_icon(size: int) -> Image.Image:
    """A cream paw print on a rounded brown square, drawn at 4x and downsampled for smooth edges."""
    s = size * 4
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, s - 1, s - 1), radius=int(s * 0.22), fill=BROWN)

    def ellipse(cx: float, cy: float, rx: float, ry: float) -> None:
        d.ellipse((s * (cx - rx), s * (cy - ry), s * (cx + rx), s * (cy + ry)), fill=CREAM)

    ellipse(0.50, 0.64, 0.20, 0.165)  # main pad
    ellipse(0.27, 0.43, 0.075, 0.095)  # toes
    ellipse(0.41, 0.30, 0.08, 0.10)
    ellipse(0.59, 0.30, 0.08, 0.10)
    ellipse(0.73, 0.43, 0.075, 0.095)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    BUILD.mkdir(parents=True, exist_ok=True)
    RES.mkdir(parents=True, exist_ok=True)
    big = paw_icon(512)
    big.save(BUILD / "icon.png")
    big.save(RES / "icon.png")
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    paw_icon(256).save(BUILD / "icon.ico", sizes=[(n, n) for n in sizes])
    tray_sizes = [16, 20, 24, 32, 40, 48]
    paw_icon(64).save(RES / "tray.ico", sizes=[(n, n) for n in tray_sizes])
    paw_icon(32).save(RES / "tray.png")
    print("Icons written to", BUILD, "and", RES)


if __name__ == "__main__":
    main()
