"""사진에서 강아지만 오려 낼 때 옷과 리본은 빼고, 털과 혀는 남기는지."""

import unittest
from types import SimpleNamespace

import numpy as np
from PIL import Image

from dog_maker.cutout import _find_things

FACE = [(200, 120), (220, 80), (180, 80), (250, 70), (150, 70)]  # 코, 두 눈, 두 귀
CHEST, MOUTH = (slice(260, 320), slice(140, 260)), (slice(130, 150), slice(185, 215))


def taken(fur, thing, where):
    """fur색 강아지의 where 자리가 thing색일 때, 강아지에서 빼는 비율(그 자리, 나머지)"""
    mask = np.zeros((400, 400), bool)
    mask[40:380, 100:300] = True
    pixels = np.full((400, 400, 3), 205, np.uint8)
    pixels[mask] = fur
    pixels[where] = thing
    image = Image.fromarray(pixels)
    points, scores = np.zeros((17, 3)), np.zeros(17)
    points[:5, :2], scores[:5] = FACE, 0.9
    out = _find_things(SimpleNamespace(image=image, points=points, scores=scores), image, mask)
    here = np.zeros_like(mask)
    here[where] = True
    return out[here].mean(), out[mask & ~here].mean()


class Things(unittest.TestCase):
    def test_ribbons_and_clothes_are_not_fur(self):
        for name, color in (
            ("빨강", (215, 25, 45)),
            ("초록", (15, 110, 80)),
            ("파랑", (40, 60, 200)),
        ):
            with self.subTest(name):
                inside, outside = taken((238, 232, 225), color, CHEST)
                self.assertGreater(inside, 0.95)
                self.assertLess(outside, 0.05)

    def test_fur_stays(self):
        for name, color in (
            ("붉은 털", (150, 70, 35)),
            ("햇빛 받은 금빛 털", (235, 170, 80)),
            ("하늘이 비친 검은 털", (35, 45, 80)),
            ("분홍 배", (225, 170, 160)),
        ):
            with self.subTest(name):
                self.assertEqual(taken((238, 232, 225), color, CHEST)[0], 0)

    def test_the_tongue_stays(self):
        pink = (215, 95, 105)
        self.assertEqual(taken((238, 232, 225), pink, MOUTH)[0], 0)


if __name__ == "__main__":
    unittest.main()
