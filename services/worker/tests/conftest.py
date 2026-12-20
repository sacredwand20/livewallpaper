import os
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

REPO = Path(__file__).resolve().parents[3]
SAMPLE_CUTOUT = REPO / "assets" / "builtin-pets" / "sample-chelsea" / "cutout.png"


def model_path() -> str | None:
    p = os.environ.get("MYPET_MODEL_PATH") or str(Path.home() / ".cache" / "mypet-models" / "birefnet-general-lite.onnx")
    return p if Path(p).is_file() else None


requires_model = pytest.mark.skipif(model_path() is None, reason="background removal model not downloaded")


def scene(width=640, height=480, at=(120, 140)) -> np.ndarray:
    """Synthetic test fixture: the licensed sample cat cut-out pasted on a patterned background."""
    yy, xx = np.mgrid[0:height, 0:width]
    bg = np.dstack([(xx * 0.3 + 80) % 255, (yy * 0.4 + 120) % 255, np.full_like(xx, 150)]).astype(np.uint8)
    im = Image.fromarray(bg)
    cut = Image.open(SAMPLE_CUTOUT).convert("RGBA")
    im.paste(cut, at, cut)
    return np.asarray(im.convert("RGB"))


class FakeSegmenter:
    """Stand-in for the model in pipeline-logic tests: everything red-ish is the 'pet'."""

    def predict(self, rgb):
        r, g, b = (rgb[:, :, i].astype(np.int32) for i in range(3))
        return ((r > 150) & (g < 100) & (b < 100)).astype(np.float32)
