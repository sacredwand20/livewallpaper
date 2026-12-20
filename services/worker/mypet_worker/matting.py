"""Turn a soft mask into a clean transparent cut-out: pick the pet, shape the edge, fix fringe colours."""
from __future__ import annotations

import cv2
import numpy as np

BINARY = 0.5


def components(mask: np.ndarray, min_area_fraction: float = 0.004, limit: int = 8) -> list[dict]:
    """Separate regions of the mask (e.g. two animals in one photo), largest first."""
    binary = (mask >= BINARY).astype(np.uint8)
    count, labels, stats, centroids = cv2.connectedComponentsWithStats(binary, connectivity=8)
    total = mask.shape[0] * mask.shape[1]
    out = []
    for i in range(1, count):
        x, y, w, h, area = (int(v) for v in stats[i])
        if area < total * min_area_fraction:
            continue
        cx, cy = centroids[i]
        out.append({"label": i, "x": x, "y": y, "width": w, "height": h, "area": area, "cx": float(cx), "cy": float(cy)})
    out.sort(key=lambda c: c["area"], reverse=True)
    out = out[:limit]
    for n, c in enumerate(out):
        c["id"] = n
    return out


def keep_components(mask: np.ndarray, keep: list[int] | None) -> np.ndarray:
    """Keep only chosen regions (ids from components()). None keeps everything.

    The soft fringe around each kept region (fur, whiskers) is kept by growing the selection a
    little before applying it, then feathering that selection so no hard seam appears.
    """
    if keep is None:
        return mask
    comps = components(mask)
    chosen = [c for c in comps if c["id"] in keep]
    if not chosen:
        return mask
    binary = (mask >= BINARY).astype(np.uint8)
    _, labels = cv2.connectedComponents(binary, connectivity=8)
    selected = np.isin(labels, [c["label"] for c in chosen]).astype(np.uint8)
    diag = float(np.hypot(*mask.shape[:2]))
    grow = max(3, int(diag * 0.015)) | 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (grow, grow))
    region = cv2.dilate(selected, kernel).astype(np.float32)
    region = cv2.GaussianBlur(region, (0, 0), sigmaX=grow / 4)
    return mask * np.clip(region * 1.5, 0, 1)


def shape_edge(mask: np.ndarray, edge_shift: float, softness: float) -> np.ndarray:
    """edge_shift < 0 pulls the edge in (removes halo), > 0 pushes it out. softness feathers it."""
    a = mask.astype(np.float32)
    shift = int(round(abs(edge_shift)))
    if shift > 0:
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * shift + 1, 2 * shift + 1))
        a = cv2.erode(a, kernel) if edge_shift < 0 else cv2.dilate(a, kernel)
    if softness > 0:
        a = cv2.GaussianBlur(a, (0, 0), sigmaX=float(softness) * 0.6)
    return np.clip(a, 0.0, 1.0)


def _blur_fusion_step(image: np.ndarray, fg: np.ndarray, bg: np.ndarray, alpha: np.ndarray, r: int):
    a = alpha[:, :, None]
    blurred_a = cv2.blur(alpha, (r, r))[:, :, None]
    blurred_fa = cv2.blur(fg * a, (r, r))
    blurred_f = blurred_fa / (blurred_a + 1e-5)
    blurred_b1a = cv2.blur(bg * (1 - a), (r, r))
    blurred_b = blurred_b1a / ((1 - blurred_a) + 1e-5)
    fg = blurred_f + a * (image - a * blurred_f - (1 - a) * blurred_b)
    return np.clip(fg, 0, 1), blurred_b


def estimate_foreground(rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Remove background colour bleeding into semi-transparent fur.

    "Approximate fast foreground colour estimation" (Forte & Pitie, ICIP 2021), two passes.
    Without it, light fur photographed on a dark floor keeps a dark outline on the desktop.
    """
    image = rgb.astype(np.float32) / 255.0
    a = alpha.astype(np.float32)
    r1 = max(31, int(max(rgb.shape[:2]) * 0.045)) | 1
    fg, blurred_b = _blur_fusion_step(image, image, image, a, r1)
    fg, _ = _blur_fusion_step(image, fg, blurred_b, a, 7)
    return (fg * 255.0 + 0.5).astype(np.uint8)


def compose(rgb: np.ndarray, alpha: np.ndarray, decontaminate: bool = True) -> np.ndarray:
    """RGBA uint8 from RGB uint8 and a 0..1 alpha."""
    colour = estimate_foreground(rgb, alpha) if decontaminate else rgb
    a8 = (np.clip(alpha, 0, 1) * 255.0 + 0.5).astype(np.uint8)
    return np.dstack([colour, a8])


def alpha_bbox(alpha8: np.ndarray, threshold: int = 8) -> tuple[int, int, int, int] | None:
    ys, xs = np.nonzero(alpha8 > threshold)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def trim(rgba: np.ndarray, pad: int = 2) -> tuple[np.ndarray, tuple[int, int]]:
    """Crop to the visible pixels (plus a little padding). Returns the crop and its offset."""
    box = alpha_bbox(rgba[:, :, 3])
    if box is None:
        return rgba, (0, 0)
    x0, y0, x1, y1 = box
    h, w = rgba.shape[:2]
    x0, y0 = max(0, x0 - pad), max(0, y0 - pad)
    x1, y1 = min(w, x1 + pad), min(h, y1 + pad)
    # Clear near-invisible noise outside the subject so hit-testing and trimming stay tight.
    out = rgba[y0:y1, x0:x1].copy()
    out[out[:, :, 3] <= 2] = 0
    return out, (x0, y0)


def coverage(alpha: np.ndarray) -> float:
    return float((alpha >= BINARY).mean())
