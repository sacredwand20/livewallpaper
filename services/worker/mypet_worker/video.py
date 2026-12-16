"""Video decoding through OpenCV's bundled FFmpeg (LGPL build shipped inside opencv-python-headless)."""
from __future__ import annotations

from typing import Iterator

import cv2
import numpy as np
from PIL import Image

from .errors import WorkerError

MAX_DURATION_SEC = 10 * 60
MAX_SIDE_DECODE = 4096


def corrupt_video() -> WorkerError:
    return WorkerError(
        "corrupt_video",
        "This video couldn't be read. It may be damaged, or use a format this computer can't decode. "
        "Try an MP4 (H.264) copy.",
    )


def sniff_video(path: str) -> str | None:
    with open(path, "rb") as f:
        head = f.read(16)
    if head[4:8] == b"ftyp":
        return "mp4"  # MP4, MOV and M4V share the ISO base media format.
    if head.startswith(b"\x1aE\xdf\xa3"):
        return "webm"  # WebM / Matroska
    if head[:4] == b"RIFF" and head[8:12] == b"AVI ":
        return "avi"
    return None


def _open(path: str) -> cv2.VideoCapture:
    if sniff_video(path) is None:
        raise WorkerError("unsupported_format", "This file isn't a supported video. Use MP4, MOV, WebM or AVI.")
    cap = cv2.VideoCapture(path, cv2.CAP_FFMPEG)
    if not cap.isOpened():
        raise corrupt_video()
    return cap


def probe(path: str) -> dict:
    cap = _open(path)
    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
        count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        ok, frame = cap.read()
        if not ok or frame is None:
            raise corrupt_video()
        h, w = frame.shape[:2]  # Orientation metadata is already applied by OpenCV.
        if fps <= 0 or fps > 240:
            fps = 30.0
        duration = count / fps if count > 0 else 0.0
        if duration <= 0:
            # Some containers don't report a frame count; measure by reading.
            n = 1
            while cap.grab():
                n += 1
                if n > MAX_DURATION_SEC * fps:
                    break
            count, duration = n, n / fps
        return {"width": int(w), "height": int(h), "fps": round(fps, 3), "frameCount": count, "durationSec": round(duration, 3)}
    finally:
        cap.release()


def iter_frames(path: str, start: float, end: float, target_fps: float, max_frames: int,
                max_side: int) -> Iterator[tuple[float, np.ndarray]]:
    """Yield (time, RGB frame) at target_fps from start (inclusive) to end (exclusive), at most max_frames."""
    cap = _open(path)
    try:
        if start > 0:
            cap.set(cv2.CAP_PROP_POS_MSEC, start * 1000.0)
        step = 1.0 / max(0.5, target_fps)
        next_t = start
        emitted = 0
        src_fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        index_guess = int(round(start * src_fps))
        while emitted < max_frames:
            ok = cap.grab()
            if not ok:
                break
            pos = cap.get(cv2.CAP_PROP_POS_MSEC)
            t = pos / 1000.0 if pos and pos > 0 else index_guess / src_fps
            index_guess += 1
            if t >= end - 1e-3:
                break
            if t + 1e-3 < next_t:
                continue
            ok, bgr = cap.retrieve()
            if not ok or bgr is None:
                break
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            h, w = rgb.shape[:2]
            k = min(1.0, max_side / max(w, h))
            if k < 1.0:
                rgb = cv2.resize(rgb, (max(1, round(w * k)), max(1, round(h * k))), interpolation=cv2.INTER_AREA)
            yield t, np.ascontiguousarray(rgb)
            emitted += 1
            next_t += step
    finally:
        cap.release()


def thumbnails(path: str, count: int, max_side: int) -> list[tuple[float, np.ndarray]]:
    info = probe(path)
    duration = max(info["durationSec"], 0.001)
    out = []
    cap = _open(path)
    try:
        for i in range(count):
            t = duration * (i + 0.5) / count
            cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000.0)
            ok, bgr = cap.read()
            if not ok or bgr is None:
                continue
            im = Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
            im.thumbnail((max_side, max_side), Image.LANCZOS)
            out.append((t, np.asarray(im)))
    finally:
        cap.release()
    return out
