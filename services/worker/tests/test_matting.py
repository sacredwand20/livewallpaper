import numpy as np

from mypet_worker import matting


def two_blobs():
    m = np.zeros((200, 300), np.float32)
    m[50:150, 20:120] = 1.0  # big
    m[80:120, 200:240] = 1.0  # small
    return m


def test_components_largest_first():
    comps = matting.components(two_blobs())
    assert [c["id"] for c in comps] == [0, 1]
    assert comps[0]["area"] > comps[1]["area"]
    assert comps[1]["x"] == 200


def test_keep_components_removes_other_animal_and_keeps_soft_fringe():
    m = two_blobs()
    m[50:150, 120:124] = 0.3  # soft fur fringe next to the big blob
    kept = matting.keep_components(m, [0])
    assert kept[100, 220] < 0.01
    assert kept[100, 60] > 0.99
    assert kept[100, 121] > 0.2


def test_shape_edge_shrinks_grows_and_feathers():
    m = two_blobs()
    assert matting.shape_edge(m, -3, 0)[100, 21] == 0
    assert matting.shape_edge(m, 3, 0)[100, 18] == 1
    soft = matting.shape_edge(m, 0, 4)
    assert 0.2 < soft[100, 20] < 0.8


def test_foreground_estimation_removes_background_bleed():
    h, w = 64, 64
    alpha = np.zeros((h, w), np.float32)
    alpha[:, :32] = 1.0
    alpha[:, 32:40] = 0.5  # semi-transparent fur
    fg, bg = np.array([220, 40, 40], np.float32), np.array([20, 20, 200], np.float32)
    image = (alpha[:, :, None] * fg + (1 - alpha[:, :, None]) * bg).astype(np.uint8)
    est = matting.estimate_foreground(image, alpha)
    observed = image[32, 35].astype(int)
    fixed = est[32, 35].astype(int)
    assert fixed[0] > observed[0] + 40  # red restored
    assert fixed[2] < observed[2] - 40  # blue bleed removed


def test_trim_crops_to_visible_pixels():
    rgba = np.zeros((100, 100, 4), np.uint8)
    rgba[20:60, 30:50] = 255
    rgba[0, 0, 3] = 1  # invisible noise must not widen the crop
    cut, (ox, oy) = matting.trim(rgba, pad=2)
    assert (ox, oy) == (28, 18)
    assert cut.shape[:2] == (44, 24)
