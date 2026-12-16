import json

import numpy as np

from mypet_worker import animation, matting


def disk_frames(n=12, w=200, h=120, radius=15, walk=8, bob=0):
    frames = []
    yy, xx = np.mgrid[0:h, 0:w]
    for i in range(n):
        cx, cy = 30 + i * walk, 80 - (bob if i % 2 else 0)
        a = ((xx - cx) ** 2 + (yy - cy) ** 2 <= radius ** 2).astype(np.uint8) * 255
        f = np.zeros((h, w, 4), np.uint8)
        f[..., 0], f[..., 3] = 200, a
        frames.append(f)
    return frames


def test_stabilize_turns_walking_across_into_walking_on_the_spot():
    out, meta = animation.stabilize(disk_frames(), fps=12, normalize_scale=False)
    boxes = [matting.alpha_bbox(f[:, :, 3]) for f in out]
    bottoms = {b[3] for b in boxes}
    centres = [(b[0] + b[2]) / 2 for b in boxes]
    assert len({f.shape for f in out}) == 1
    assert max(bottoms) - min(bottoms) <= 1  # feet on one line
    assert max(centres) - min(centres) <= 4  # no drifting across the frame
    assert abs(meta["groundY"] - max(bottoms)) <= 2


def test_ground_lock_removes_vertical_jitter():
    out, _ = animation.stabilize(disk_frames(walk=0, bob=5), fps=12, normalize_scale=False)
    bottoms = [matting.alpha_bbox(f[:, :, 3])[3] for f in out]
    assert max(bottoms) - min(bottoms) <= 1


def test_track_subject_follows_the_same_animal():
    masks = []
    for i in range(5):
        m = np.zeros((100, 200), np.float32)
        m[40:70, 10 + i * 5:40 + i * 5] = 1  # our pet, moving right
        m[10:90, 150:195] = 1 if i != 2 else 0  # a bigger animal that appears and vanishes
        masks.append(m)
    # The user pointed at our pet (left); the bigger animal on the right is ignored.
    tracked = animation.track_subject(masks, hint=(0.12, 0.55))
    for i, m in enumerate(tracked):
        assert m[55, 25 + i * 5] > 0.9
        assert m[50, 170] < 0.01
    # Without a hint the largest animal is chosen and then followed.
    tracked = animation.track_subject(masks)
    assert tracked[0][50, 170] > 0.9 and tracked[0][55, 25] < 0.01


def test_find_loop_end_matches_the_first_frame():
    frames = disk_frames(n=10, walk=0, bob=0)
    # Make a cycle of 6 by changing the size every frame.
    for i, f in enumerate(frames):
        f[:, :, 3] = 0
        r = 10 + (i % 6) * 3
        yy, xx = np.mgrid[0:f.shape[0], 0:f.shape[1]]
        f[:, :, 3] = ((xx - 100) ** 2 + (yy - 60) ** 2 <= r * r) * 255
    assert animation.find_loop_end(frames) == 6


def test_crossfade_keeps_sequence_shorter_and_blends():
    frames = [np.full((4, 4, 4), i * 10, np.uint8) for i in range(12)]
    out = animation.crossfade(frames, 3)
    assert len(out) == 9
    assert out[0][0, 0, 0] == 30
    assert 0 < out[-1][0, 0, 0] < 110


def test_write_animation_manifest(tmp_path):
    frames, meta = animation.stabilize(disk_frames(n=4), fps=8, normalize_scale=False)
    manifest = animation.write_animation(frames, str(tmp_path / "anim"), 8, meta, {"source": "test"})
    saved = json.loads((tmp_path / "anim" / "manifest.json").read_text())
    assert saved == manifest
    assert saved["frameCount"] == 4 and len(saved["frames"]) == 4
    assert (tmp_path / "anim" / "frame_0003.png").is_file()
    assert (tmp_path / "anim" / "thumb.png").is_file()
    assert not list((tmp_path / "anim").glob("*.part"))
