"""Frame sequences: tracking, stabilisation, ground alignment, loops, and the on-disk format.

On disk an animation is a folder of RGBA PNG frames plus manifest.json:
  {"version": 1, "frameCount": n, "fps": f, "width": w, "height": h,
   "anchorX": x, "groundY": y, "frames": ["frame_0000.png", ...]}
(anchorX, groundY) is the point between the pet's feet in every frame.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from . import matting
from .images import save_png

MANIFEST_VERSION = 1


# ---- per-frame subject tracking -----------------------------------------------------------

def track_subject(masks: list[np.ndarray], hint: tuple[float, float] | None = None) -> list[np.ndarray]:
    """Keep the same animal in every frame: the region nearest the previous frame's one.

    The first frame uses the region nearest `hint` (a 0..1 point the user clicked), or the
    largest region. Frames with no region keep an empty mask.
    """
    out: list[np.ndarray] = []
    prev: tuple[float, float] | None = None
    if hint is not None and masks:
        h, w = masks[0].shape[:2]
        prev = (hint[0] * w, hint[1] * h)
    for m in masks:
        comps = matting.components(m, min_area_fraction=0.002)
        if not comps:
            out.append(np.zeros_like(m))
            continue
        if prev is None:
            pick = comps[0]
        else:
            diag = float(np.hypot(*m.shape[:2]))

            def score(c: dict) -> float:
                dist = np.hypot(c["cx"] - prev[0], c["cy"] - prev[1]) / diag
                return dist - 0.15 * (c["area"] / comps[0]["area"])

            pick = min(comps, key=score)
        prev = (pick["cx"], pick["cy"])
        out.append(matting.keep_components(m, [pick["id"]]))
    return out


def temporal_smooth(frames: list[np.ndarray], masks: list[np.ndarray], strength: float) -> list[np.ndarray]:
    """Reduce edge flicker: where the picture didn't change between frames, blend uncertain
    mask pixels with the previous frame's mask. Moving parts are left alone (no ghosting)."""
    if strength <= 0 or len(masks) < 2:
        return masks
    out = [masks[0]]
    prev_gray = cv2.cvtColor(frames[0], cv2.COLOR_RGB2GRAY).astype(np.float32)
    for frame, m in zip(frames[1:], masks[1:]):
        gray = cv2.cvtColor(frame, cv2.COLOR_RGB2GRAY).astype(np.float32)
        still = cv2.GaussianBlur((np.abs(gray - prev_gray) < 10).astype(np.float32), (0, 0), 2)
        uncertain = ((m > 0.03) & (m < 0.97)) | ((out[-1] > 0.03) & (out[-1] < 0.97))
        w = strength * still * uncertain
        out.append(((1 - w) * m + w * out[-1]).astype(np.float32))
        prev_gray = gray
    return out


# ---- stabilisation and ground alignment ---------------------------------------------------

def _smooth(values: np.ndarray, window: int, times: np.ndarray | None = None) -> np.ndarray:
    """Moving average that follows steady drift exactly (no lag at the clip's ends): the
    straight-line trend is removed first, only the wobble around it is averaged."""
    v = values.astype(np.float64)
    if window <= 1 or len(v) < 3:
        return v
    t = np.arange(len(v), dtype=np.float64) if times is None else np.asarray(times, dtype=np.float64)
    trend = np.polyval(np.polyfit(t, v, 1), t)
    resid = v - trend
    window = min(window, len(v) if len(v) % 2 else len(v) - 1)
    pad = window // 2
    padded = np.pad(resid, (pad, pad), mode="reflect")
    return trend + np.convolve(padded, np.ones(window) / window, mode="valid")


def stabilize(
    rgba_frames: list[np.ndarray],
    fps: float,
    lock_ground: bool = True,
    normalize_scale: bool = True,
    max_side: int = 512,
    times: list[float] | None = None,
) -> tuple[list[np.ndarray], dict]:
    """Put the pet in the same place in every frame.

    Horizontal drift (the pet walking across the camera view, or camera shake) is removed with a
    moving average, so walking becomes walking on the spot; the desktop window does the moving.
    With lock_ground the feet sit on the same line in every frame. With normalize_scale a pet
    walking towards or away from the camera keeps a steady size (within 0.8x-1.25x).
    """
    boxes = [matting.alpha_bbox(f[:, :, 3]) for f in rgba_frames]
    valid = [i for i, b in enumerate(boxes) if b is not None]
    if not valid:
        raise ValueError("no visible pet in any frame")
    # Frames where the pet vanished reuse the nearest valid box.
    filled = []
    for i, b in enumerate(boxes):
        if b is None:
            j = min(valid, key=lambda v: abs(v - i))
            b = boxes[j]
        filled.append(b)
    arr = np.array(filled, dtype=np.float64)
    cx = (arr[:, 0] + arr[:, 2]) / 2
    bottom = arr[:, 3]
    height = arr[:, 3] - arr[:, 1]
    window = max(3, int(round(fps * 0.6)) | 1)
    t = np.asarray(times, dtype=np.float64) if times is not None and len(times) == len(rgba_frames) else None
    cx_s = _smooth(cx, window, t)
    bottom_s = bottom if lock_ground else _smooth(bottom, window, t)
    if normalize_scale:
        h_s = _smooth(height, max(window, 9))
        scales = np.clip(np.median(height) / np.maximum(h_s, 1), 0.8, 1.25)
    else:
        scales = np.ones(len(rgba_frames))

    # Where each frame lands relative to the anchor, after scaling.
    placed = []
    for f, s, x, y in zip(rgba_frames, scales, cx_s, bottom_s):
        h, w = f.shape[:2]
        placed.append((s, -x * s, -y * s, w * s, h * s))
    # Union of visible areas around the anchor decides the canvas.
    left = right = top = bottom_ext = 0.0
    for (s, ox, oy, _, _), b in zip(placed, filled):
        x0, y0, x1, y1 = b
        left = min(left, ox + x0 * s)
        right = max(right, ox + x1 * s)
        top = min(top, oy + y0 * s)
        bottom_ext = max(bottom_ext, oy + y1 * s)
    pad = 4
    width = right - left + 2 * pad
    height_c = bottom_ext - top + 2 * pad
    fit = min(1.0, max_side / max(width, height_c))
    out_w = max(8, int(np.ceil(width * fit)))
    out_h = max(8, int(np.ceil(height_c * fit)))
    anchor_x = (pad - left) * fit
    ground_y = (pad - top) * fit

    out = []
    for f, (s, ox, oy, _, _) in zip(rgba_frames, placed):
        k = s * fit
        tx = anchor_x + ox * fit
        ty = ground_y + oy * fit
        m = np.array([[k, 0, tx], [0, k, ty]], dtype=np.float32)
        # Warp premultiplied colour so transparent edges don't pick up dark fringes.
        a = f[:, :, 3:4].astype(np.float32) / 255.0
        pre = np.dstack([f[:, :, :3].astype(np.float32) * a, a * 255.0])
        warped = cv2.warpAffine(pre, m, (out_w, out_h), flags=cv2.INTER_AREA if k < 1 else cv2.INTER_LINEAR,
                                borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
        wa = warped[:, :, 3:4] / 255.0
        rgb = np.where(wa > 1e-4, warped[:, :, :3] / np.maximum(wa, 1e-4), 0)
        frame = np.dstack([np.clip(rgb, 0, 255), np.clip(warped[:, :, 3:4], 0, 255)]).astype(np.uint8)
        frame[frame[:, :, 3] <= 2] = 0
        out.append(frame)
    return out, {"anchorX": round(float(anchor_x), 2), "groundY": round(float(ground_y), 2), "width": out_w, "height": out_h}


# ---- loops --------------------------------------------------------------------------------

def _small_alpha(f: np.ndarray, size: int = 64) -> np.ndarray:
    return cv2.resize(f[:, :, 3], (size, size), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0


def find_loop_end(frames: list[np.ndarray], min_fraction: float = 0.5) -> int:
    """Pick the frame (in the second half) that best matches the first one, so the loop
    restarts with the smallest visible jump. Returns the exclusive end index."""
    n = len(frames)
    if n < 6:
        return n
    first = _small_alpha(frames[0])
    best, best_i = None, n
    for i in range(max(3, int(n * min_fraction)), n):
        diff = float(np.abs(_small_alpha(frames[i]) - first).mean())
        if best is None or diff < best:
            best, best_i = diff, i
    return best_i


def crossfade(frames: list[np.ndarray], count: int) -> list[np.ndarray]:
    """Blend the last `count` frames towards the first ones so the loop seam is soft."""
    n = len(frames)
    count = min(count, n // 3)
    if count <= 0:
        return frames
    head = frames[:count]
    tail = frames[n - count:]
    blended = []
    for k, (t, h) in enumerate(zip(tail, head)):
        w = (k + 1) / (count + 1)
        mixed = t.astype(np.float32) * (1 - w) + h.astype(np.float32) * w
        blended.append(np.clip(mixed + 0.5, 0, 255).astype(np.uint8))
    # The sequence starts after the head frames; the blended tail turns into them, so the jump
    # from the last frame back to the first is the natural step head[-1] -> frames[count].
    return frames[count: n - count] + blended


def match_size(frames: list[np.ndarray]) -> list[np.ndarray]:
    """Pad frames to a common size, bottom-centred (used by imports with mixed sizes)."""
    w = max(f.shape[1] for f in frames)
    h = max(f.shape[0] for f in frames)
    out = []
    for f in frames:
        canvas = np.zeros((h, w, 4), dtype=np.uint8)
        x = (w - f.shape[1]) // 2
        y = h - f.shape[0]
        canvas[y:y + f.shape[0], x:x + f.shape[1]] = f
        out.append(canvas)
    return out


def ground_of(frames: list[np.ndarray]) -> dict:
    """Anchor for frames that are already aligned: lowest visible row and median centre."""
    boxes = [b for b in (matting.alpha_bbox(f[:, :, 3]) for f in frames) if b]
    h, w = frames[0].shape[:2]
    if not boxes:
        return {"anchorX": w / 2, "groundY": float(h), "width": w, "height": h}
    arr = np.array(boxes, dtype=np.float64)
    return {
        "anchorX": round(float(np.median((arr[:, 0] + arr[:, 2]) / 2)), 2),
        "groundY": round(float(arr[:, 3].max()), 2),
        "width": w,
        "height": h,
    }


def crop_common(frames: list[np.ndarray], pad: int = 2) -> tuple[list[np.ndarray], tuple[int, int]]:
    boxes = [b for b in (matting.alpha_bbox(f[:, :, 3]) for f in frames) if b]
    if not boxes:
        return frames, (0, 0)
    h, w = frames[0].shape[:2]
    x0 = max(0, min(b[0] for b in boxes) - pad)
    y0 = max(0, min(b[1] for b in boxes) - pad)
    x1 = min(w, max(b[2] for b in boxes) + pad)
    y1 = min(h, max(b[3] for b in boxes) + pad)
    return [f[y0:y1, x0:x1].copy() for f in frames], (x0, y0)


def fit_frames(frames: list[np.ndarray], max_side: int) -> list[np.ndarray]:
    h, w = frames[0].shape[:2]
    k = min(1.0, max_side / max(w, h))
    if k >= 1.0:
        return frames
    size = (max(1, round(w * k)), max(1, round(h * k)))
    return [np.asarray(Image.fromarray(f).resize(size, Image.LANCZOS)) for f in frames]


# ---- storage ------------------------------------------------------------------------------

def write_animation(frames: list[np.ndarray], out_dir: str, fps: float, meta: dict, extra: dict | None = None) -> dict:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    names = []
    for i, f in enumerate(frames):
        name = f"frame_{i:04d}.png"
        save_png(f, out / name, compress=4)
        names.append(name)
    manifest = {
        "version": MANIFEST_VERSION,
        "frameCount": len(frames),
        "fps": round(float(fps), 3),
        "width": int(frames[0].shape[1]),
        "height": int(frames[0].shape[0]),
        "anchorX": meta["anchorX"],
        "groundY": meta["groundY"],
        "frames": names,
        **(extra or {}),
    }
    tmp = out / "manifest.json.part"
    tmp.write_text(json.dumps(manifest, indent=1))
    os.replace(tmp, out / "manifest.json")
    # A small preview of the middle frame for lists.
    mid = frames[len(frames) // 2]
    im = Image.fromarray(mid)
    im.thumbnail((192, 192), Image.LANCZOS)
    im.save(out / "thumb.png")
    return manifest
