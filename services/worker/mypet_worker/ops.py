"""Jobs the app can ask the worker to run. Each takes validated params and a JobContext."""
from __future__ import annotations

import os
import platform
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import numpy as np
from PIL import Image, ImageSequence

from . import animation, matting, speech, video
from .errors import WorkerError, no_subject
from .images import ANIMATION_KINDS, PHOTO_KINDS, has_transparency, load_gray, load_photo, load_rgb_png, open_image, save_png, thumbnail
from .model import MODEL_NAME, Segmenter, default_threads

MAX_ANIMATION_FRAMES = 240


@dataclass
class WorkerConfig:
    model_path: str
    cache_dir: str | None
    roots: list[str]
    threads: int = field(default_factory=default_threads)
    verify_model: bool = True


class JobContext:
    def __init__(self, progress: Callable[[float, str], None], cancelled: Callable[[], bool]):
        self._progress = progress
        self._cancelled = cancelled

    def progress(self, fraction: float, stage: str) -> None:
        self.check()
        self._progress(max(0.0, min(1.0, fraction)), stage)

    def check(self) -> None:
        if self._cancelled():
            from .errors import Cancelled

            raise Cancelled()


class Ops:
    def __init__(self, config: WorkerConfig):
        self.config = config
        self._segmenter: Segmenter | None = None
        self._speech: speech.Transcriber | None = None
        self._roots = [Path(r).resolve() for r in config.roots]

    # ---- helpers ----------------------------------------------------------------------

    def path(self, value: Any, must_exist: bool = False) -> Path:
        """Only paths inside the app's own data folders are accepted."""
        if not isinstance(value, str) or not value or "\x00" in value:
            raise WorkerError("invalid_params", "Invalid file path.")
        p = Path(value).resolve()
        if not any(p == r or r in p.parents for r in self._roots):
            raise WorkerError("invalid_params", "File path outside the app's data folder.")
        if must_exist and not p.exists():
            raise WorkerError("file_missing", "A file needed for this step is missing. Try importing it again.")
        return p

    def segmenter(self, ctx: JobContext) -> Segmenter:
        if self._segmenter is None:
            ctx.progress(0.02, "Loading the background removal model")
            self._segmenter = Segmenter(self.config.model_path, self.config.threads, self.config.cache_dir,
                                        verify=self.config.verify_model)
        return self._segmenter

    # ---- info -------------------------------------------------------------------------

    def hello(self, params: dict, ctx: JobContext) -> dict:
        import cv2
        import onnxruntime

        model = Path(self.config.model_path)
        return {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "onnxruntime": onnxruntime.__version__,
            "opencv": cv2.__version__,
            "pillow": Image.__version__,
            "model": MODEL_NAME,
            "modelPresent": model.is_file(),
            "threads": self.config.threads,
            "platform": sys.platform,
        }

    # ---- photos -----------------------------------------------------------------------

    def segment_photo(self, params: dict, ctx: JobContext) -> dict:
        src = self.path(params.get("input"), must_exist=True)
        out = self.path(params.get("outDir"))
        out.mkdir(parents=True, exist_ok=True)
        max_side = int(params.get("maxSide", 2048))
        ctx.progress(0.01, "Reading the photo")
        rgb, alpha, info = load_photo(src, max(256, min(4096, max_side)))
        crop = params.get("crop")
        if crop:
            rgb, alpha = _crop(rgb, alpha, crop)
        save_png(rgb, out / "source.png")
        if alpha is not None and params.get("useExistingAlpha", True):
            ctx.progress(0.5, "Using the photo's own transparency")
            mask = alpha.astype(np.float32) / 255.0
            used_model = False
        else:
            seg = self.segmenter(ctx)
            ctx.progress(0.15, "Removing the background")
            mask = seg.predict(rgb)
            used_model = True
        if matting.coverage(mask) < 0.002:
            raise no_subject()
        mask8 = (mask * 255 + 0.5).astype(np.uint8)
        save_png(mask8, out / "mask_auto.png")
        save_png(mask8, out / "mask.png")
        ctx.progress(0.8, "Cleaning up the edges")
        comps = matting.components(mask)
        result = self._compose(out, rgb, mask, params, ctx)
        return {**info, "width": int(rgb.shape[1]), "height": int(rgb.shape[0]), "components": comps,
                "usedModel": used_model, **result}

    def compose(self, params: dict, ctx: JobContext) -> dict:
        d = self.path(params.get("dir"), must_exist=True)
        ctx.progress(0.1, "Applying your changes")
        rgb = load_rgb_png(d / "source.png")
        mask = load_gray(d / "mask.png", (rgb.shape[1], rgb.shape[0])).astype(np.float32) / 255.0
        result = self._compose(d, rgb, mask, params, ctx)
        return {"components": matting.components(mask), **result}

    def _compose(self, d: Path, rgb: np.ndarray, mask: np.ndarray, params: dict, ctx: JobContext) -> dict:
        keep = params.get("keep")
        if keep is not None and not (isinstance(keep, list) and all(isinstance(k, int) for k in keep)):
            raise WorkerError("invalid_params", "Invalid selection.")
        softness = float(params.get("softness", 1.0))
        edge = float(params.get("edgeShift", 0.0))
        if not (0 <= softness <= 20 and -20 <= edge <= 20):
            raise WorkerError("invalid_params", "Edge settings out of range.")
        alpha = matting.keep_components(mask, keep)
        if keep is not None:
            # What the background editor starts from: the mask with only the chosen animal(s).
            save_png((np.clip(alpha, 0, 1) * 255 + 0.5).astype(np.uint8), d / "mask_selected.png")
        alpha = matting.shape_edge(alpha, edge, softness)
        if matting.coverage(alpha) < 0.001 and float(alpha.max()) < 0.5:
            raise WorkerError("empty_result", "Nothing would be left of the pet with these settings. Undo the last change.")
        ctx.progress(0.9, "Saving the cut-out")
        rgba = matting.compose(rgb, alpha, decontaminate=bool(params.get("decontaminate", True)))
        cut, (ox, oy) = matting.trim(rgba, pad=2)
        save_png(cut, d / "cutout.png")
        save_png(thumbnail(cut, 256), d / "thumb.png")
        return {"cutout": {"width": int(cut.shape[1]), "height": int(cut.shape[0]), "offsetX": ox, "offsetY": oy}}

    # ---- video ------------------------------------------------------------------------

    def probe_video(self, params: dict, ctx: JobContext) -> dict:
        src = self.path(params.get("input"), must_exist=True)
        info = video.probe(str(src))
        if info["durationSec"] > video.MAX_DURATION_SEC:
            raise WorkerError("video_too_long", "This video is longer than 10 minutes. Trim it to the part with your pet first.")
        return info

    def video_thumbnails(self, params: dict, ctx: JobContext) -> dict:
        src = self.path(params.get("input"), must_exist=True)
        out = self.path(params.get("outDir"))
        out.mkdir(parents=True, exist_ok=True)
        count = max(1, min(24, int(params.get("count", 10))))
        items = []
        for i, (t, rgb) in enumerate(video.thumbnails(str(src), count, int(params.get("maxSide", 160)))):
            ctx.progress((i + 1) / count, "Making previews")
            name = f"thumb_{i:02d}.jpg"
            Image.fromarray(rgb).save(out / name, quality=82)
            items.append({"time": round(t, 3), "file": name})
        return {"thumbnails": items}

    def process_video(self, params: dict, ctx: JobContext) -> dict:
        src = self.path(params.get("input"), must_exist=True)
        out = self.path(params.get("outDir"))
        start = float(params.get("start", 0))
        end = float(params.get("end", start + 3))
        fps = float(params.get("fps", 12))
        max_frames = int(params.get("maxFrames", 72))
        if not (0 <= start < end and 1 <= fps <= 30 and 2 <= max_frames <= MAX_ANIMATION_FRAMES):
            raise WorkerError("invalid_params", "Invalid trim or frame settings.")
        expected = max(1, min(max_frames, int(round((end - start) * fps))))
        seg = self.segmenter(ctx)
        frames: list[np.ndarray] = []
        masks: list[np.ndarray] = []
        times: list[float] = []
        ctx.progress(0.05, "Reading video frames")
        for t, rgb in video.iter_frames(str(src), start, end, fps, max_frames, int(params.get("inferSide", 768))):
            ctx.progress(0.05 + 0.75 * len(frames) / max(1, expected), f"Removing the background (frame {len(frames) + 1} of {expected})")
            frames.append(rgb)
            times.append(t)
            masks.append(seg.predict(rgb))
        if len(frames) < 2:
            raise WorkerError("too_few_frames", "Not enough frames in the selected part. Choose a longer section.")
        ctx.progress(0.82, "Keeping the outline steady")
        hint = params.get("subject")
        if hint is not None:
            try:
                hint = (min(1.0, max(0.0, float(hint["x"]))), min(1.0, max(0.0, float(hint["y"]))))
            except Exception:
                raise WorkerError("invalid_params", "Invalid pet position.") from None
        masks = animation.track_subject(masks, hint)
        masks = animation.temporal_smooth(frames, masks, float(params.get("temporal", 0.5)))
        if sum(1 for m in masks if matting.coverage(m) > 0.002) < len(masks) // 2:
            raise no_subject()
        softness = float(params.get("softness", 1.0))
        rgba = []
        for rgb, m in zip(frames, masks):
            ctx.check()
            rgba.append(matting.compose(rgb, matting.shape_edge(m, float(params.get("edgeShift", 0)), softness)))
        ctx.progress(0.9, "Lining up the frames")
        if params.get("stabilize", True):
            rgba, meta = animation.stabilize(rgba, fps, lock_ground=bool(params.get("lockGround", True)),
                                             normalize_scale=bool(params.get("normalizeScale", True)),
                                             max_side=int(params.get("outputSide", 512)), times=times)
        else:
            rgba, _ = animation.crop_common(rgba)
            rgba = animation.fit_frames(rgba, int(params.get("outputSide", 512)))
            meta = animation.ground_of(rgba)
        loop_end = animation.find_loop_end(rgba) if params.get("autoLoop", True) else len(rgba)
        rgba = rgba[:loop_end]
        rgba = animation.crossfade(rgba, int(params.get("crossfade", 0)))
        ctx.progress(0.95, "Saving the animation")
        manifest = animation.write_animation(rgba, str(out), fps, meta, {"source": "video", "start": start, "end": end})
        return {"manifest": manifest}

    # ---- importing ready-made animations ----------------------------------------------

    def _finish_import(self, rgba: list[np.ndarray], params: dict, out: Path, ctx: JobContext, source: str) -> dict:
        if not rgba:
            raise WorkerError("empty_import", "No frames were found in this file.")
        if len(rgba) > MAX_ANIMATION_FRAMES:
            raise WorkerError("too_many_frames", f"Animations can have at most {MAX_ANIMATION_FRAMES} frames.")
        if params.get("removeBackground") or not any(has_transparency(Image.fromarray(f)) for f in rgba[:3]):
            seg = self.segmenter(ctx)
            done = []
            for i, f in enumerate(rgba):
                ctx.progress(0.2 + 0.6 * i / len(rgba), f"Removing the background (frame {i + 1} of {len(rgba)})")
                m = seg.predict(np.ascontiguousarray(f[:, :, :3]))
                done.append(matting.compose(f[:, :, :3], m))
            rgba = done
        rgba = animation.match_size(rgba)
        rgba, _ = animation.crop_common(rgba)
        rgba = animation.fit_frames(rgba, int(params.get("outputSide", 512)))
        meta = animation.ground_of(rgba)
        fps = float(params.get("fps", 12))
        if not 1 <= fps <= 60:
            raise WorkerError("invalid_params", "Frame rate must be between 1 and 60.")
        ctx.progress(0.9, "Saving the animation")
        return {"manifest": animation.write_animation(rgba, str(out), fps, meta, {"source": source})}

    def import_frames(self, params: dict, ctx: JobContext) -> dict:
        files = params.get("files")
        if not isinstance(files, list) or not 1 <= len(files) <= MAX_ANIMATION_FRAMES:
            raise WorkerError("invalid_params", "Choose between 1 and 240 frame images.")
        out = self.path(params.get("outDir"))
        rgba = []
        for i, f in enumerate(files):
            ctx.progress(0.2 * i / len(files), "Reading frames")
            im = open_image(self.path(f, must_exist=True), PHOTO_KINDS)
            rgba.append(_limit(np.asarray(im.convert("RGBA"))))
        return self._finish_import(rgba, params, out, ctx, "frames")

    def import_spritesheet(self, params: dict, ctx: JobContext) -> dict:
        src = self.path(params.get("input"), must_exist=True)
        out = self.path(params.get("outDir"))
        cols, rows = int(params.get("columns", 1)), int(params.get("rows", 1))
        count = int(params.get("frameCount", cols * rows))
        if not (1 <= cols <= 64 and 1 <= rows <= 64 and 1 <= count <= cols * rows):
            raise WorkerError("invalid_params", "Invalid sprite sheet layout.")
        sheet = np.asarray(open_image(src, ("png", "webp")).convert("RGBA"))
        h, w = sheet.shape[:2]
        fw, fh = w // cols, h // rows
        if fw < 4 or fh < 4:
            raise WorkerError("invalid_params", "The sprite sheet is too small for that many frames.")
        rgba = [_limit(sheet[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw].copy())
                for r in range(rows) for c in range(cols)][:count]
        return self._finish_import(rgba, params, out, ctx, "spritesheet")

    def import_animated(self, params: dict, ctx: JobContext) -> dict:
        src = self.path(params.get("input"), must_exist=True)
        out = self.path(params.get("outDir"))
        im = open_image(src, ANIMATION_KINDS)
        rgba, durations = [], []
        for frame in ImageSequence.Iterator(im):
            if len(rgba) >= MAX_ANIMATION_FRAMES:
                raise WorkerError("too_many_frames", f"Animations can have at most {MAX_ANIMATION_FRAMES} frames.")
            rgba.append(_limit(np.asarray(frame.convert("RGBA"))))
            durations.append(frame.info.get("duration") or im.info.get("duration") or 83)
        if "fps" not in params:
            params = {**params, "fps": max(1.0, min(60.0, 1000.0 / max(1.0, float(np.median(durations)))))}
        return self._finish_import(rgba, params, out, ctx, "animated-image")


    # ---- speech -----------------------------------------------------------------------

    def transcribe(self, params: dict, ctx: JobContext) -> dict:
        """A push-to-talk recording to text, offline. The model and the recording are in the app's folders."""
        model = self.path(params.get("model"), must_exist=True)
        if model.suffix != ".bin":
            raise WorkerError("invalid_params", "Invalid speech model.")
        audio = speech.read_wav(self.path(params.get("input"), must_exist=True))
        language = params.get("language", "auto")
        ctx.progress(0.1, "Listening to the recording")
        if self._speech is None:
            self._speech = speech.Transcriber(self.config.threads)
        return self._speech.transcribe(model, audio, language if isinstance(language, str) else "auto")

    def speech_available(self, params: dict, ctx: JobContext) -> dict:
        try:
            pw = speech.binding()
        except WorkerError:
            return {"available": False}
        return {"available": True, "sampleRate": int(pw.WHISPER_SAMPLE_RATE)}


def _limit(rgba: np.ndarray, max_side: int = 2048) -> np.ndarray:
    h, w = rgba.shape[:2]
    k = min(1.0, max_side / max(w, h))
    if k < 1.0:
        rgba = np.asarray(Image.fromarray(rgba).resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS))
    return np.ascontiguousarray(rgba)


def _crop(rgb: np.ndarray, alpha: np.ndarray | None, crop: Any):
    try:
        x, y, w, h = (float(crop[k]) for k in ("x", "y", "width", "height"))
    except Exception:
        raise WorkerError("invalid_params", "Invalid crop.") from None
    if not (0 <= x < 1 and 0 <= y < 1 and 0 < w <= 1 and 0 < h <= 1):
        raise WorkerError("invalid_params", "Invalid crop.")
    H, W = rgb.shape[:2]
    x0, y0 = int(x * W), int(y * H)
    x1, y1 = min(W, int(round((x + w) * W))), min(H, int(round((y + h) * H)))
    if x1 - x0 < 16 or y1 - y0 < 16:
        raise WorkerError("invalid_params", "The crop is too small.")
    rgb = np.ascontiguousarray(rgb[y0:y1, x0:x1])
    if alpha is not None:
        alpha = np.ascontiguousarray(alpha[y0:y1, x0:x1])
    return rgb, alpha


OPS = ("hello", "segment_photo", "compose", "probe_video", "video_thumbnails", "process_video",
       "import_frames", "import_spritesheet", "import_animated", "transcribe", "speech_available")
