"""CI check of offline speech to text with a real model and a spoken sentence.

Usage: python -s -E speech_check.py <model.bin> <speech.wav>
The WAV must be 16 kHz mono 16-bit (CI makes it with the Windows system voice). Prints the text
and fails unless the key words are recognised.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from mypet_worker import speech  # noqa: E402


def main() -> int:
    model, wav = Path(sys.argv[1]), Path(sys.argv[2])
    audio = speech.read_wav(wav)
    t = speech.Transcriber(4)
    t0 = time.time()
    out = t.transcribe(model, audio, "en")
    took = time.time() - t0
    silence = t.transcribe(model, audio[:16000] * 0, "auto")
    t.close()
    print(f"heard: {out['text']!r} ({out['seconds']} s of audio in {took:.1f} s, model load included)")
    print(f"silence: {silence['text']!r}")
    words = out["text"].lower()
    missing = [w for w in ("remind", "feed", "cat") if w not in words]
    if missing:
        print(f"missing words: {missing}")
        return 1
    if silence["text"]:
        print("silence produced text")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
