import io
import struct
import zlib

import numpy as np
import pytest
from PIL import Image

from mypet_worker.errors import WorkerError
from mypet_worker.images import load_photo, sniff


def write(tmp_path, name, data):
    p = tmp_path / name
    p.write_bytes(data)
    return p


def test_sniff_uses_content_not_extension(tmp_path):
    buf = io.BytesIO()
    Image.new("RGB", (4, 4)).save(buf, "PNG")
    assert sniff(write(tmp_path, "photo.jpg", buf.getvalue())) == "png"
    assert sniff(write(tmp_path, "x.png", b"<html>not an image</html>")) is None


def test_rejects_non_images(tmp_path):
    with pytest.raises(WorkerError) as e:
        load_photo(write(tmp_path, "evil.png", b"MZ\x90\x00" + b"\x00" * 100), 1024)
    assert e.value.code == "unsupported_format"


def test_truncated_image_is_reported_as_corrupt(tmp_path):
    buf = io.BytesIO()
    Image.fromarray(np.random.default_rng(0).integers(0, 255, (200, 200, 3), dtype=np.uint8)).save(buf, "JPEG")
    with pytest.raises(WorkerError) as e:
        load_photo(write(tmp_path, "cut.jpg", buf.getvalue()[:600]), 1024)
    assert e.value.code == "corrupt_image"


def test_decompression_bomb_is_refused(tmp_path):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 30000, 30000, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(b"\x00" * 10)) + chunk(b"IEND", b"")
    with pytest.raises(WorkerError) as e:
        load_photo(write(tmp_path, "bomb.png", png), 1024)
    assert e.value.code == "image_too_large"


def test_exif_orientation_is_applied_and_size_limited(tmp_path):
    im = Image.new("RGB", (400, 200), (255, 0, 0))
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 degrees clockwise when displayed
    p = tmp_path / "rotated.jpg"
    im.save(p, "JPEG", exif=exif.tobytes())
    rgb, alpha, info = load_photo(p, 100)
    assert rgb.shape[:2] == (100, 50)  # upright: taller than wide, longest side 100
    assert alpha is None
    assert info["originalWidth"] == 400


def test_existing_transparency_is_returned(tmp_path):
    arr = np.zeros((50, 50, 4), np.uint8)
    arr[10:40, 10:40] = (200, 100, 50, 255)
    p = tmp_path / "cut.png"
    Image.fromarray(arr).save(p)
    rgb, alpha, _ = load_photo(p, 1024)
    assert alpha is not None and alpha[0, 0] == 0 and alpha[25, 25] == 255
