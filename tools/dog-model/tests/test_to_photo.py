"""심은 머리털을 사진의 윤곽에 맞춰 줄이고 늘이는 계산. AI는 부르지 않는다."""

import unittest
from types import SimpleNamespace as Some

import numpy as np

from dog_maker import to_photo
from dog_maker.cam import proj
from dog_maker.shape import PARTS, V, length, nrm

WIDE, TALL, FOCAL = 400, 400, 900.0
SKULL = 0.05  # 가짜 머리의 반지름(m)


def front(tilt=0.0, yaw=0.0):
    """강아지 얼굴을 앞에서 보는 카메라. 화면의 가운데에 머리가 온다"""
    from scipy.spatial.transform import Rotation as Ro

    face = np.array([[1.0, 0, 0], [0, 0, -1], [0, 1, 0]])  # 강아지는 -y를 본다
    look = Ro.from_euler("z", tilt, degrees=True).as_matrix() @ face
    look = look @ Ro.from_euler("z", yaw, degrees=True).as_matrix()
    at = V(0, 0, 0.9) - look @ to_photo.MIDDLE
    return dict(cam=np.r_[Ro.from_matrix(look).as_rotvec(), at], f=FOCAL, w=WIDE, h=TALL, sil=0.02)


def fur(long, n=6000):
    """공처럼 둥근 머리에 바깥으로 곧게 선 털"""
    way = nrm(np.random.default_rng(1).normal(0, 1, (n, 3)))
    root = to_photo.MIDDLE + SKULL * way
    w = np.zeros((n, len(PARTS)), np.float32)
    w[:, PARTS.index("skull")] = 1
    pos = root[:, None] + way[:, None] * np.linspace(0, long, 9)[None, :, None]
    return dict(root=root, pos=pos.astype(np.float32), len=np.full(n, long, np.float32), w=w)


def photo(c, reach, one_side=None):
    """머리 가운데에서 reach(m)까지가 강아지인 사진. one_side: 강아지의 한쪽만 거기까지고 나머지는 이만큼"""
    y, x = np.mgrid[:TALL, :WIDE] + 0.5
    p, z = proj(to_photo.MIDDLE[None], c["cam"], *(c[k] for k in "fwh"))
    far = np.hypot(x - p[0, 0], y - p[0, 1]) * z[0] / c["f"]
    limit = np.where(x < p[0, 0], reach, reach if one_side is None else one_side)
    return Some(mask=far < limit)


def fitted(reach, long=0.03, kind="drop", one_side=None, **how):
    c = front(**how)
    dog = Some(placed=lambda p: p, ratios=dict(head=1.0), kind=kind)
    H = fur(long)
    new = to_photo.fit(Some(found=dict(front=photo(c, reach, one_side))), dict(front=c), dog, H)
    tip = new["pos"][:, -1] - to_photo.MIDDLE
    way = np.degrees(np.arctan2(np.abs(tip[:, 0]), tip[:, 2]))
    face = H["root"][:, 1] < -0.21
    return lambda a, b: float(np.median(new["len"][face & (way >= a) & (way < b)])), new, H


class Fit(unittest.TestCase):
    def test_hair_past_the_outline_is_cut_back(self):
        for tilt in (0, 20):
            with self.subTest(tilt=tilt):
                long, new, _ = fitted(SKULL + 0.018, tilt=tilt)
                self.assertLess(long(0, 120), 0.024)
                self.assertGreater(long(0, 120), 0.03 * to_photo.LEAST - 1e-6)
                np.testing.assert_allclose(
                    length(new["pos"][:, -1] - new["root"]), new["len"], atol=1e-5
                )

    def test_short_hair_grows_only_where_the_outline_is_hair(self):
        """선 귀가 있는 쪽의 윤곽은 귀의 크기라서, 털로 메우면 갈기가 된다"""
        for kind, side in (("drop", True), ("prick", False)):
            with self.subTest(kind=kind):
                long, *_ = fitted(SKULL + 0.045, kind=kind)
                self.assertGreater(long(0, 8), 0.034)
                self.assertEqual(long(50, 80) > 0.034, side)

    def test_hair_that_already_fits_stays(self):
        _, new, H = fitted(SKULL + 0.0305)
        np.testing.assert_allclose(new["pos"], H["pos"], atol=1e-4)

    def test_one_side_alone_is_a_tilted_head_not_short_hair(self):
        long, *_ = fitted(SKULL + 0.012, one_side=SKULL + 0.032)
        self.assertGreater(long(40, 120), 0.0285)

    def test_a_turned_face_is_not_used(self):
        _, new, H = fitted(SKULL + 0.01, yaw=50)
        self.assertIs(new, H)


if __name__ == "__main__":
    unittest.main()
