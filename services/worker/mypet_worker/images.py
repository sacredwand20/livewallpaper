"""Safe loading and saving of untrusted images."""
from __future__ import annotations

import os
import warnings
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

from .errors import WorkerError, corrupt_image, image_too_large, unsupported_image

MAX_PIXELS = 80_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS

PHOTO_KINDS = ("jpeg", "png", "webp")
ANIMATION_KINDS = ("png", "webp", "gif")


def sniff(path: str | os.PathLike) -> str | None:
    """Identify an image by its first bytes, never by its file name."""
    with open(path, "rb") as f:
        head = f.read(16)
    if head.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    if head[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return None


def open_image(path: str | os.PathLike, allowed: tuple[str, ...]) -> Image.Image:
    kind = sniff(path)
    if kind not in allowed:
        raise unsupported_image()
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            im = Image.open(path)
            if im.width * im.height > MAX_PIXELS:
                raise image_too_large()
            im.load()
    except WorkerError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise image_too_large() from None
    except MemoryError:
        raise WorkerError("out_of_memory", "Not enough memory to open this photo. Close other apps and try again.") from None
    except Exception:
        raise corrupt_image() from None
    return im


def has_transparency(im: Image.Image) -> bool:
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        alpha = np.asarray(im.convert("RGBA"))[:, :, 3]
        return bool((alpha < 250).mean() > 0.01)
    return False


def fit_size(width: int, height: int, max_side: int) -> tuple[int, int]:
    scale = min(1.0, max_side / max(width, height))
    return max(1, round(width * scale)), max(1, round(height * scale))


def load_photo(path: str | os.PathLike, max_side: int) -> tuple[np.ndarray, np.ndarray | None, dict]:
    """Load a photo upright (EXIF orientation applied), downscaled to max_side.

    Returns RGB uint8, the photo's own alpha channel if it already has transparency, and info.
    """
    im = open_image(path, PHOTO_KINDS)
    original = {"width": im.width, "height": im.height}
    try:
        im = ImageOps.exif_transpose(im)
    except Exception:
        pass  # Broken EXIF must not stop the import; the pixels are still fine.
    transparent = has_transparency(im)
    rgba = im.convert("RGBA")
    size = fit_size(rgba.width, rgba.height, max_side)
    if size != rgba.size:
        rgba = rgba.resize(size, Image.LANCZOS)
    arr = np.asarray(rgba)
    rgb = np.ascontiguousarray(arr[:, :, :3])
    alpha = np.ascontiguousarray(arr[:, :, 3]) if transparent else None
    info = {"originalWidth": original["width"], "originalHeight": original["height"], "width": size[0], "height": size[1]}
    return rgb, alpha, info


def save_png(arr: np.ndarray, path: str | os.PathLike, compress: int = 6) -> None:
    """Write a PNG atomically so a crash never leaves a half-written file behind."""
    path = Path(path)
    tmp = path.with_name(path.name + ".part")
    Image.fromarray(arr).save(tmp, format="PNG", compress_level=compress)
    os.replace(tmp, path)


def load_gray(path: str | os.PathLike, size: tuple[int, int] | None = None) -> np.ndarray:
    im = open_image(path, ("png",))
    g = im.convert("L")
    if size and g.size != size:
        g = g.resize(size, Image.BILINEAR)
    return np.asarray(g)


def load_rgb_png(path: str | os.PathLike) -> np.ndarray:
    return np.ascontiguousarray(np.asarray(open_image(path, ("png",)).convert("RGB")))


def thumbnail(rgba: np.ndarray, max_side: int) -> np.ndarray:
    im = Image.fromarray(rgba)
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    return np.asarray(im)
