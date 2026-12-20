"""Write SYNTHETIC test media from the licensed sample cat cut-out (no personal pet media).

  video  <cutout.png> <out.mp4>      the cat gliding and bobbing over a generated background
                                     (MPEG-4 Part 2 through OpenCV, so no extra encoder is needed)
  apng   <cutout.png> <out.png>      a transparent animated PNG of the cat bobbing
  frames <cutout.png> <out dir>      transparent PNG frames of the same

The sample is the bundled Chelsea cat (see docs/ASSET_LICENSES.md).
"""
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

W, H, FPS, SECONDS = 640, 360, 15, 3


def cat(cutout: str, height: int) -> Image.Image:
    im = Image.open(cutout).convert("RGBA")
    k = height / im.height
    return im.resize((round(im.width * k), height), Image.LANCZOS)


def background() -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W]
    return np.dstack([(xx * 0.3 + 80) % 255, (yy * 0.4 + 120) % 255, np.full_like(xx, 150)]).astype(np.uint8)


def video(cutout: str, out: str) -> None:
    sprite = cat(cutout, 200)
    bg = Image.fromarray(background())
    writer = cv2.VideoWriter(out, cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    if not writer.isOpened():
        raise SystemExit("OpenCV could not open an MPEG-4 writer")
    for i in range(FPS * SECONDS):
        frame = bg.copy()
        x = 60 + i * 4
        y = 130 + round(3 * np.sin(i * 0.9))
        frame.paste(sprite, (x, y), sprite)
        writer.write(cv2.cvtColor(np.asarray(frame.convert("RGB")), cv2.COLOR_RGB2BGR))
    writer.release()


def bob_frames(cutout: str, n: int = 6) -> list[Image.Image]:
    sprite = cat(cutout, 160)
    frames = []
    for i in range(n):
        canvas = Image.new("RGBA", (sprite.width + 8, sprite.height + 12), (0, 0, 0, 0))
        canvas.paste(sprite, (4, 6 + round(5 * np.sin(i / n * 2 * np.pi))), sprite)
        frames.append(canvas)
    return frames


def apng(cutout: str, out: str) -> None:
    frames = bob_frames(cutout)
    frames[0].save(out, format="PNG", save_all=True, append_images=frames[1:], duration=100, loop=0, disposal=1)


def frames_dir(cutout: str, out: str) -> None:
    d = Path(out)
    d.mkdir(parents=True, exist_ok=True)
    for i, f in enumerate(bob_frames(cutout)):
        f.save(d / f"bob_{i + 1}.png")


if __name__ == "__main__":
    kind, cutout, out = sys.argv[1], sys.argv[2], sys.argv[3]
    {"video": video, "apng": apng, "frames": frames_dir}[kind](cutout, out)
