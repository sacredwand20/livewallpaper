"""Offline speech to text with whisper.cpp (MIT), through the low-level pywhispercpp binding.

Only the compiled `_pywhispercpp` module is used (it needs nothing but numpy); the higher-level
`pywhispercpp` package would pull in model downloaders and network libraries we don't want. The
model file is downloaded and checked by the app; this module only reads it. Audio is a short
16 kHz mono 16-bit WAV that the app wrote from a push-to-talk recording.
"""
from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

from .errors import WorkerError

SAMPLE_RATE = 16000
MAX_SECONDS = 60
LANGUAGES = ("auto", "en", "de", "es", "fr", "it", "ja", "nl", "pl", "pt", "zh")


def unavailable() -> WorkerError:
    return WorkerError("speech_unavailable", "Speech recognition isn't available in this copy of MyPet. Reinstall it to repair it.")


def binding():
    try:
        import _pywhispercpp as pw  # type: ignore[import-not-found]
    except ImportError as err:  # pragma: no cover - depends on the runtime
        raise unavailable() from err
    return pw


def read_wav(path: Path) -> np.ndarray:
    """Samples as float32 in [-1, 1]; only the format the app writes is accepted."""
    try:
        with wave.open(str(path), "rb") as w:
            if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != SAMPLE_RATE:
                raise WorkerError("invalid_audio", "The recording couldn't be read. Try again.")
            n = w.getnframes()
            if n > SAMPLE_RATE * MAX_SECONDS:
                raise WorkerError("audio_too_long", "The recording is too long. Keep it under a minute.")
            raw = w.readframes(n)
    except (wave.Error, EOFError) as err:
        raise WorkerError("invalid_audio", "The recording couldn't be read. Try again.") from err
    return (np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0).copy()


class Transcriber:
    """Keeps one model loaded while the worker runs (the worker exits when idle)."""

    def __init__(self, threads: int):
        self.threads = max(1, threads)
        self._ctx = None
        self._model: str | None = None

    def _load(self, model: Path):
        pw = binding()
        if self._ctx is not None and self._model == str(model):
            return pw, self._ctx
        self.close()
        # The binding can't report a failed load, so check the file is a whisper.cpp model first.
        try:
            with open(model, "rb") as f:
                magic = f.read(4)
        except OSError as err:
            raise WorkerError("speech_model_invalid", "The speech model couldn't be read. Download it again in Settings.") from err
        if magic != b"lmgg" or model.stat().st_size < 1_000_000:
            raise WorkerError("speech_model_invalid", "The speech model is damaged. Remove it in Settings and download it again.")
        ctx = pw.whisper_init_from_file_with_params(str(model), pw.whisper_context_default_params())
        self._ctx, self._model = ctx, str(model)
        return pw, ctx

    def transcribe(self, model: Path, audio: np.ndarray, language: str) -> dict:
        if language not in LANGUAGES:
            raise WorkerError("invalid_params", "Unknown language.")
        pw, ctx = self._load(model)
        if audio.size < SAMPLE_RATE // 4 or float(np.max(np.abs(audio))) < 1e-3:
            return {"text": "", "language": language, "seconds": round(audio.size / SAMPLE_RATE, 2)}
        params = pw.whisper_full_default_params(pw.whisper_sampling_strategy.WHISPER_SAMPLING_GREEDY)
        for name, value in (
            ("n_threads", self.threads),
            # "" makes whisper.cpp detect the language.
            ("language", "" if language == "auto" else language),
            ("translate", False),
            ("no_context", True),
            ("print_progress", False),
            ("print_realtime", False),
            ("print_timestamps", False),
            ("print_special", False),
            ("suppress_blank", True),
        ):
            setattr(params, name, value)
        pw.whisper_full(ctx, params, audio, audio.size)
        parts = []
        for i in range(pw.whisper_full_n_segments(ctx)):
            text = pw.whisper_full_get_segment_text(ctx, i)
            if isinstance(text, bytes):
                text = text.decode("utf-8", errors="replace")
            parts.append(text.strip())
        text = " ".join(p for p in parts if p)
        # whisper marks silence and noise with bracketed tags; they aren't words the user said.
        if text.strip().startswith(("[", "(")) and text.strip().endswith(("]", ")")):
            text = ""
        return {"text": text[:2000], "language": language, "seconds": round(audio.size / SAMPLE_RATE, 2)}

    def close(self) -> None:
        if self._ctx is not None:
            try:
                binding().whisper_free(self._ctx)
            except Exception:  # noqa: BLE001
                pass
        self._ctx = None
        self._model = None
