import json

import cv2
import numpy as np
import pytest
from PIL import Image

from mypet_worker import matting
from mypet_worker.ops import Ops, WorkerConfig
from mypet_worker.video import probe
from test_server import final, run

from conftest import FakeSegmenter, model_path, requires_model, scene


def make_video(path, frames=24, fps=12, size=(320, 240)):
    """Synthetic fixture: a red ball 'walking' right across a grey floor."""
    w, h = size
    vw = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (w, h))
    assert vw.isOpened()
    yy, xx = np.mgrid[0:h, 0:w]
    for i in range(frames):
        img = np.full((h, w, 3), 120, np.uint8)
        cx = 40 + i * 9
        img[(xx - cx) ** 2 + (yy - 170) ** 2 <= 30 ** 2] = (30, 30, 230)  # BGR red
        vw.write(img)
    vw.release()


@pytest.fixture
def ops(tmp_path):
    o = Ops(WorkerConfig(model_path=model_path() or "missing", cache_dir=None, roots=[str(tmp_path)], threads=2))
    return o


def test_probe_and_thumbnails(ops, tmp_path):
    v = tmp_path / "walk.mp4"
    make_video(v)
    info = probe(str(v))
    assert info["width"] == 320 and info["height"] == 240
    assert abs(info["durationSec"] - 2.0) < 0.2
    msgs = run(ops, {"id": "t", "op": "video_thumbnails", "params": {"input": str(v), "outDir": str(tmp_path / "th"), "count": 4}})
    res = final(msgs, "t")["result"]
    assert len(res["thumbnails"]) == 4
    assert (tmp_path / "th" / res["thumbnails"][0]["file"]).is_file()


def test_not_a_video(ops, tmp_path):
    f = tmp_path / "fake.mp4"
    f.write_bytes(b"hello world, definitely not a video file")
    msgs = run(ops, {"id": "x", "op": "probe_video", "params": {"input": str(f)}})
    assert final(msgs, "x")["code"] == "unsupported_format"


def test_process_video_pipeline(ops, tmp_path):
    v = tmp_path / "walk.mp4"
    make_video(v)
    ops._segmenter = FakeSegmenter()
    out = tmp_path / "anim"
    msgs = run(ops, {"id": "v", "op": "process_video", "params": {
        "input": str(v), "outDir": str(out), "start": 0.25, "end": 1.5, "fps": 8, "maxFrames": 40,
        "softness": 0, "autoLoop": False}})
    res = final(msgs, "v")
    assert res["type"] == "result", res
    m = res["result"]["manifest"]
    assert m["frameCount"] == 10 and m["fps"] == 8
    frames = [np.asarray(Image.open(out / f)) for f in m["frames"]]
    boxes = [matting.alpha_bbox(f[:, :, 3]) for f in frames]
    centres = [(b[0] + b[2]) / 2 for b in boxes]
    assert max(centres) - min(centres) <= 4  # walks on the spot
    assert max(b[3] for b in boxes) - min(b[3] for b in boxes) <= 1  # on the ground line
    assert json.loads((out / "manifest.json").read_text())["groundY"] == m["groundY"]
    assert frames[0][0, 0, 3] == 0  # background is gone


def test_trim_validation(ops, tmp_path):
    v = tmp_path / "walk.mp4"
    make_video(v)
    ops._segmenter = FakeSegmenter()
    msgs = run(ops, {"id": "v", "op": "process_video", "params": {"input": str(v), "outDir": str(tmp_path / "a"), "start": 2, "end": 1}})
    assert final(msgs, "v")["code"] == "invalid_params"


def test_import_animated_webp(ops, tmp_path):
    frames = []
    for i in range(6):
        im = Image.new("RGBA", (80, 60), (0, 0, 0, 0))
        im.paste((200, 90, 40, 255), (10 + i * 5, 20, 40 + i * 5, 55))
        frames.append(im)
    src = tmp_path / "anim.webp"
    frames[0].save(src, save_all=True, append_images=frames[1:], duration=100, loop=0, lossless=True)
    msgs = run(ops, {"id": "w", "op": "import_animated", "params": {"input": str(src), "outDir": str(tmp_path / "out")}})
    m = final(msgs, "w")["result"]["manifest"]
    assert m["frameCount"] == 6 and abs(m["fps"] - 10) < 0.01


def test_import_spritesheet(ops, tmp_path):
    sheet = Image.new("RGBA", (200, 100), (0, 0, 0, 0))
    for i in range(8):
        c, r = i % 4, i // 4
        sheet.paste((50, 120, 200, 255), (c * 50 + 10, r * 50 + 10, c * 50 + 40, r * 50 + 45))
    src = tmp_path / "sheet.png"
    sheet.save(src)
    msgs = run(ops, {"id": "s", "op": "import_spritesheet", "params": {
        "input": str(src), "outDir": str(tmp_path / "out"), "columns": 4, "rows": 2, "frameCount": 7, "fps": 6}})
    m = final(msgs, "s")["result"]["manifest"]
    assert m["frameCount"] == 7 and m["fps"] == 6


@requires_model
def test_real_video_background_removal(ops, tmp_path):
    """Real model on a short synthetic clip made from the licensed sample cat."""
    v = tmp_path / "cat.mp4"
    vw = cv2.VideoWriter(str(v), cv2.VideoWriter_fourcc(*"mp4v"), 6, (480, 360))
    for i in range(3):
        vw.write(cv2.cvtColor(scene(480, 360, at=(20 + i * 15, 50)), cv2.COLOR_RGB2BGR))
    vw.release()
    msgs = run(ops, {"id": "r", "op": "process_video", "params": {
        "input": str(v), "outDir": str(tmp_path / "anim"), "start": 0, "end": 1, "fps": 6, "maxFrames": 3, "autoLoop": False}})
    res = final(msgs, "r")
    assert res["type"] == "result", res
    assert res["result"]["manifest"]["frameCount"] == 3
