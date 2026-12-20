"""The worker's protocol and jobs, run in-process through the same Server the app talks to."""
import io
import json
import time

import cv2
import numpy as np
import pytest
from PIL import Image

from mypet_worker.ops import Ops, WorkerConfig
from mypet_worker.server import Server

from conftest import FakeSegmenter, model_path, requires_model, scene


class Collect(io.StringIO):
    def messages(self):
        return [json.loads(l) for l in self.getvalue().splitlines() if l.strip()]


def run(ops, *requests):
    out = Collect()
    stdin = io.StringIO("".join(json.dumps(r) + "\n" for r in requests))
    Server(ops, out).serve(stdin)
    return out.messages()


def final(messages, job_id):
    return next(m for m in messages if m.get("id") == job_id and m["type"] in ("result", "error"))


@pytest.fixture
def ops(tmp_path):
    return Ops(WorkerConfig(model_path=model_path() or str(tmp_path / "missing.onnx"),
                            cache_dir=str(tmp_path / "cache"), roots=[str(tmp_path)], threads=2))


def test_ready_and_hello(ops):
    msgs = run(ops, {"id": "a", "op": "hello"})
    assert msgs[0]["type"] == "ready"
    res = final(msgs, "a")["result"]
    assert res["model"] == "birefnet-general-lite" and res["opencv"]


def test_unknown_op_and_bad_lines_are_rejected(ops):
    out = Collect()
    Server(ops, out).serve(io.StringIO('not json\n[1,2]\n{"id":"x","op":"rm -rf"}\n'))
    msgs = out.messages()
    assert final(msgs, "x")["code"] == "invalid_op"


def test_paths_outside_the_data_folder_are_refused(ops, tmp_path):
    msgs = run(ops, {"id": "p", "op": "segment_photo", "params": {"input": "/etc/passwd", "outDir": str(tmp_path / "o")}})
    assert final(msgs, "p")["code"] == "invalid_params"


def test_missing_model_gives_readable_error(tmp_path):
    ops = Ops(WorkerConfig(model_path=str(tmp_path / "nope.onnx"), cache_dir=None, roots=[str(tmp_path)]))
    src = tmp_path / "in.png"
    Image.fromarray(scene()).save(src)
    msgs = run(ops, {"id": "m", "op": "segment_photo", "params": {"input": str(src), "outDir": str(tmp_path / "o")}})
    err = final(msgs, "m")
    assert err["code"] == "model_missing" and "Reinstall" in err["message"]


def test_cancel_before_start(ops, tmp_path):
    src = tmp_path / "in.png"
    Image.fromarray(scene()).save(src)
    ops._segmenter = FakeSegmenter()
    out = Collect()
    server = Server(ops, out)
    server.cancelled.add("c")
    server.run_job({"id": "c", "op": "segment_photo", "params": {"input": str(src), "outDir": str(tmp_path / "o")}})
    assert final(out.messages(), "c")["code"] == "cancelled"


def test_existing_transparent_png_skips_the_model(ops, tmp_path):
    rgba = np.zeros((120, 160, 4), np.uint8)
    rgba[30:100, 40:120] = (180, 120, 60, 255)
    src = tmp_path / "already-cut.png"
    Image.fromarray(rgba).save(src)
    msgs = run(ops, {"id": "t", "op": "segment_photo", "params": {"input": str(src), "outDir": str(tmp_path / "pose")}})
    res = final(msgs, "t")["result"]
    assert res["usedModel"] is False
    cut = np.asarray(Image.open(tmp_path / "pose" / "cutout.png"))
    assert cut.shape[2] == 4 and res["cutout"]["width"] == cut.shape[1]
    assert abs(cut.shape[1] - 84) <= 2 and abs(cut.shape[0] - 74) <= 2


def test_compose_after_mask_edit(ops, tmp_path):
    d = tmp_path / "pose"
    d.mkdir()
    rgb = scene()
    Image.fromarray(rgb).save(d / "source.png")
    mask = np.zeros(rgb.shape[:2], np.uint8)
    mask[100:300, 100:400] = 255
    Image.fromarray(mask).save(d / "mask.png")
    msgs = run(ops, {"id": "c", "op": "compose", "params": {"dir": str(d), "softness": 0, "edgeShift": 0}})
    res = final(msgs, "c")["result"]
    assert res["cutout"]["width"] == 304 and res["cutout"]["height"] == 204
    # Erasing everything is refused instead of producing an invisible pet.
    Image.fromarray(np.zeros_like(mask)).save(d / "mask.png")
    msgs = run(ops, {"id": "e", "op": "compose", "params": {"dir": str(d)}})
    assert final(msgs, "e")["code"] == "empty_result"



def test_compose_with_one_animal_selected_writes_editor_mask(ops, tmp_path):
    d = tmp_path / "pose"
    d.mkdir()
    rgb = scene()
    Image.fromarray(rgb).save(d / "source.png")
    mask = np.zeros(rgb.shape[:2], np.uint8)
    mask[60:300, 40:260] = 255  # bigger animal
    mask[120:260, 380:520] = 255  # smaller animal
    Image.fromarray(mask).save(d / "mask.png")
    msgs = run(ops, {"id": "k", "op": "compose", "params": {"dir": str(d), "softness": 0, "edgeShift": 0, "keep": [1]}})
    res = final(msgs, "k")["result"]
    assert len(res["components"]) == 2
    selected = np.asarray(Image.open(d / "mask_selected.png"))
    assert selected.shape == mask.shape
    assert selected[190, 450] == 255 and selected[180, 150] == 0
    assert abs(res["cutout"]["width"] - 144) <= 4

@requires_model
def test_real_background_removal_on_photo(ops, tmp_path):
    src = tmp_path / "photo.jpg"
    Image.fromarray(scene()).save(src, quality=92)
    t = time.time()
    msgs = run(ops, {"id": "s", "op": "segment_photo", "params": {"input": str(src), "outDir": str(tmp_path / "pose")}})
    res = final(msgs, "s")
    assert res["type"] == "result", res
    res = res["result"]
    assert res["usedModel"] is True and len(res["components"]) >= 1
    assert any(m["type"] == "progress" for m in msgs)
    mask = np.asarray(Image.open(tmp_path / "pose" / "mask.png"))
    truth = np.zeros(mask.shape, bool)
    cut = np.asarray(Image.open(scene.__globals__["SAMPLE_CUTOUT"]))
    truth[140:140 + cut.shape[0], 120:120 + cut.shape[1]] = cut[:, :, 3] > 128
    pred = mask > 128
    iou = (pred & truth).sum() / (pred | truth).sum()
    print(f"IoU vs known cat shape: {iou:.3f}; {time.time() - t:.1f}s")
    assert iou > 0.85
    out = np.asarray(Image.open(tmp_path / "pose" / "cutout.png"))
    assert out.shape[2] == 4 and out[0, 0, 3] == 0


@requires_model
def test_blank_photo_reports_no_pet(ops, tmp_path):
    src = tmp_path / "wall.png"
    Image.new("RGB", (300, 200), (200, 200, 200)).save(src)
    msgs = run(ops, {"id": "b", "op": "segment_photo", "params": {"input": str(src), "outDir": str(tmp_path / "pose")}})
    assert final(msgs, "b")["code"] == "no_subject"
