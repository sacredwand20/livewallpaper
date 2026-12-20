"""Speech to text: input checks always; a real transcription when a model and a spoken sample exist.

CI on Windows downloads the whisper model and speaks a sentence with the system voice
(System.Speech) into a 16 kHz WAV, then sets MYPET_SPEECH_MODEL and MYPET_SPEECH_SAMPLE.
"""
import io
import json
import os
import wave
from pathlib import Path

import numpy as np
import pytest

from mypet_worker import speech
from mypet_worker.ops import Ops, WorkerConfig
from mypet_worker.server import Server


def write_wav(path: Path, samples: np.ndarray, rate: int = 16000, channels: int = 1) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())


def run(ops, *requests):
    out = io.StringIO()
    Server(ops, out).serve(io.StringIO("".join(json.dumps(r) + "\n" for r in requests)))
    return [json.loads(l) for l in out.getvalue().splitlines() if l.strip()]


def final(msgs, job_id):
    return next(m for m in msgs if m.get("id") == job_id and m["type"] in ("result", "error"))


@pytest.fixture
def ops(tmp_path):
    return Ops(WorkerConfig(model_path=str(tmp_path / "missing.onnx"), cache_dir=None, roots=[str(tmp_path)], threads=2))


def test_only_the_app_format_is_read(tmp_path):
    ok = tmp_path / "ok.wav"
    write_wav(ok, np.zeros(1600, dtype=np.float32))
    assert speech.read_wav(ok).shape == (1600,)
    stereo = tmp_path / "stereo.wav"
    write_wav(stereo, np.zeros(3200, dtype=np.float32), channels=2)
    with pytest.raises(speech.WorkerError) as e:
        speech.read_wav(stereo)
    assert e.value.code == "invalid_audio"
    junk = tmp_path / "junk.wav"
    junk.write_bytes(b"not a wav at all")
    with pytest.raises(speech.WorkerError):
        speech.read_wav(junk)
    long = tmp_path / "long.wav"
    write_wav(long, np.zeros(16000 * 61, dtype=np.float32))
    with pytest.raises(speech.WorkerError) as e:
        speech.read_wav(long)
    assert e.value.code == "audio_too_long"


def test_damaged_model_and_outside_paths_are_refused(ops, tmp_path, tmp_path_factory):
    rec = tmp_path / "rec.wav"
    write_wav(rec, np.zeros(16000, dtype=np.float32))
    bad = tmp_path / "ggml-tiny.bin"
    bad.write_bytes(b"\0" * 2_000_000)
    msgs = run(ops, {"id": "a", "op": "transcribe", "params": {"model": str(bad), "input": str(rec)}})
    err = final(msgs, "a")
    assert err["type"] == "error" and err["code"] in ("speech_model_invalid", "speech_unavailable")
    outside = tmp_path_factory.mktemp("elsewhere") / "ggml-tiny.bin"
    outside.write_bytes(b"lmgg")
    msgs = run(ops, {"id": "b", "op": "transcribe", "params": {"model": str(outside), "input": str(rec)}})
    assert final(msgs, "b")["code"] == "invalid_params"
    msgs = run(ops, {"id": "c", "op": "transcribe", "params": {"model": str(bad), "input": str(rec), "language": "xx"}})
    assert final(msgs, "c")["type"] == "error"


def test_binding_is_reported(ops):
    msgs = run(ops, {"id": "a", "op": "speech_available"})
    assert final(msgs, "a")["type"] == "result"


MODEL = os.environ.get("MYPET_SPEECH_MODEL")
SAMPLE = os.environ.get("MYPET_SPEECH_SAMPLE")


@pytest.mark.skipif(not MODEL or not Path(MODEL).is_file(), reason="speech model not downloaded")
def test_silence_gives_no_words(tmp_path):
    t = speech.Transcriber(2)
    assert t.transcribe(Path(MODEL), np.zeros(16000, dtype=np.float32), "auto")["text"] == ""
    t.close()


@pytest.mark.skipif(not MODEL or not SAMPLE or not Path(MODEL).is_file(), reason="speech model or spoken sample missing")
def test_real_speech_is_transcribed():
    t = speech.Transcriber(2)
    out = t.transcribe(Path(MODEL), speech.read_wav(Path(SAMPLE)), "en")
    t.close()
    words = out["text"].lower()
    print("transcribed:", out)
    # The sample says: "Please remind me to feed the cat at six o'clock."
    assert "remind" in words and "feed" in words and "cat" in words
