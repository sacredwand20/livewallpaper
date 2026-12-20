"""BiRefNet (general, lite) background removal with ONNX Runtime.

Pre- and post-processing follow rembg's BiRefNet session (MIT licence) so results match rembg;
the session is run directly to avoid bundling rembg's unused dependencies (numba, scipy,
scikit-image, pymatting) into the installer.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image

from .errors import WorkerError

MODEL_NAME = "birefnet-general-lite"
MODEL_SHA256 = "5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333"
MODEL_BYTES = 224_005_088
INPUT_SIZE = 1024
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
# If the raw model output never gets this confident, there is no subject to cut out.
MIN_PEAK = 0.35


def verify_model(path: str, cache_dir: str | None) -> None:
    """Check the model file is the approved one. The hash is cached by size and mtime."""
    p = Path(path)
    if not p.is_file():
        raise WorkerError(
            "model_missing",
            "The background removal model is missing. Reinstall MyPet Desktop to restore it.",
        )
    st = p.stat()
    if st.st_size != MODEL_BYTES:
        raise WorkerError("model_corrupt", "The background removal model is damaged. Reinstall MyPet Desktop to repair it.")
    stamp = {"size": st.st_size, "mtime": int(st.st_mtime), "sha256": MODEL_SHA256}
    marker = Path(cache_dir) / "model-verified.json" if cache_dir else None
    if marker and marker.is_file():
        try:
            if json.loads(marker.read_text()) == stamp:
                return
        except Exception:
            pass
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    if h.hexdigest() != MODEL_SHA256:
        raise WorkerError("model_corrupt", "The background removal model is damaged. Reinstall MyPet Desktop to repair it.")
    if marker:
        try:
            marker.parent.mkdir(parents=True, exist_ok=True)
            marker.write_text(json.dumps(stamp))
        except OSError:
            pass


class Segmenter:
    def __init__(self, model_path: str, threads: int, cache_dir: str | None = None, verify: bool = True):
        if verify:
            verify_model(model_path, cache_dir)
        import onnxruntime as ort

        so = ort.SessionOptions()
        so.intra_op_num_threads = max(1, threads)
        so.inter_op_num_threads = 1
        so.log_severity_level = 3
        so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        try:
            self.session = ort.InferenceSession(model_path, sess_options=so, providers=["CPUExecutionProvider"])
        except Exception as err:
            raise WorkerError("model_corrupt", f"The background removal model could not be loaded ({type(err).__name__}).") from None
        self.input_name = self.session.get_inputs()[0].name

    def predict(self, rgb: np.ndarray) -> np.ndarray:
        """Return a soft foreground mask (float32, 0..1) the same size as the RGB image."""
        h, w = rgb.shape[:2]
        im = Image.fromarray(rgb).resize((INPUT_SIZE, INPUT_SIZE), Image.LANCZOS)
        x = np.asarray(im, dtype=np.float32)
        x = x / max(float(x.max()), 1e-6)
        x = (x - MEAN) / STD
        x = np.ascontiguousarray(x.transpose(2, 0, 1)[None, ...], dtype=np.float32)
        try:
            out = self.session.run(None, {self.input_name: x})[0]
        except MemoryError:
            raise WorkerError("out_of_memory", "Not enough memory to remove the background. Close other apps and try again.") from None
        logits = np.asarray(out, dtype=np.float32).reshape(out.shape[-2], out.shape[-1])
        pred = 1.0 / (1.0 + np.exp(-logits))
        peak = float(pred.max())
        lo = float(pred.min())
        if peak < MIN_PEAK:
            return np.zeros((h, w), dtype=np.float32)
        pred = (pred - lo) / max(peak - lo, 1e-6)
        mask = Image.fromarray((pred * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)
        return np.asarray(mask, dtype=np.float32) / 255.0


def default_threads() -> int:
    n = os.cpu_count() or 2
    return max(1, min(8, n - 1))
