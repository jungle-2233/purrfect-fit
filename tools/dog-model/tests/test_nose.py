"""코의 크기가 사진과 같은지, 갈색 코를 노란 조명으로 읽지 않는지."""

import copy
import unittest
from unittest import mock

import numpy as np
from dog_maker import coat, nose, paint, white
from dog_maker.anydog import Any
from dog_maker.read_photos import Job
from dog_maker.table import T
from PIL import Image, ImageDraw

AHEAD = dict(cam=[np.pi / 2, 0, 0, 0, 0, 1], f=1000.0)  # 정면에서 찍은 카메라


def face_photo(width, face=(205, 170, 130), color=(20, 18, 18)):
    """두 눈 사이가 100픽셀이고 코 너비가 width픽셀인 얼굴"""
    image = Image.new("RGB", (400, 400), face)
    ImageDraw.Draw(image).ellipse([200 - width / 2, 235, 200 + width / 2, 275], fill=color)
    return image


def size(width, told=None, usual=0.5, flat=False, spots=True, **look):
    points = dict(eyes=[(150, 160, 0.9), (250, 160, 0.9)] if spots else [], nose=(200, 255, 0.9))
    photo = dict(pt=points, size=(400, 400), nose=told)
    job = Job(dict(front=face_photo(width, **look)), {}, dict(photos=dict(front=photo)), {})
    return nose.size(job, dict(front=AHEAD), usual, flat)


class Size(unittest.TestCase):
    def test_wide_and_narrow_noses_are_told_apart(self):
        self.assertAlmostEqual(size(40), 0.40, delta=0.06)
        self.assertAlmostEqual(size(60), 0.60, delta=0.06)

    def test_a_black_face_goes_by_the_look_of_the_head(self):
        """검은 얼굴에서는 코와 털이 갈리지 않아 어두운 폭을 못 잰다"""
        self.assertAlmostEqual(size(40, told=0.42, face=(30, 28, 28)), 0.42, delta=0.01)

    def test_a_dark_muzzle_is_not_all_nose(self):
        """검은 주둥이까지 코로 재면 짐작한 값과 크게 다르다. 그때는 짐작한 값을 따른다"""
        self.assertLess(size(70, told=0.36), 0.45)

    def test_without_a_clear_nose_flat_faces_get_a_smaller_one(self):
        self.assertAlmostEqual(size(40, usual=0.5, spots=False), 0.5)
        self.assertAlmostEqual(size(40, usual=0.5, spots=False, flat=True), 0.4)


class InTheFur(unittest.TestCase):
    def test_a_smaller_nose_does_not_sink_into_the_face(self):
        """코를 작게 고친 만큼 코끝이 뒤로 가면, 얼굴이 납작한 페키니즈의 코가 털 속에 묻힌다"""
        tips = []
        for size, out in ((0.80, 0.0), (0.64, 0.0016)):
            kind = copy.deepcopy(T["pekingese"])
            kind["face"].update(ns=size, no=out)
            dog = Any().load(kind)
            tips.append(dog.NOSE[1] - 0.0100 * dog.NOSE_S[0])
        self.assertAlmostEqual(*tips, places=5)

    def test_hair_in_front_of_the_nose_is_cut(self):
        """이마에서 내려온 털은 코에 닿기 전에 잘리고, 코에서 먼 털은 그대로다"""
        down = np.linspace(0, 0.04, 9)[:, None] * [0, 0, -1.0]
        roots = np.array([[0.0, -0.01, 0.02], [0.05, -0.01, 0.02]])
        hair = roots[:, None] + down
        keep = np.ones(2, bool)
        cut, long = coat.clear_eye(
            hair, np.full(2, 0.04), keep, np.zeros(3), np.array([0, -1.0, 0]), 0.01
        )
        self.assertGreater(cut[0, :, 2].min(), 0.009)
        self.assertAlmostEqual(long[1], 0.04)
        np.testing.assert_allclose(cut[1], hair[1])


class LightColor(unittest.TestCase):
    def seen(self, *breeds):
        """이 품종으로 읽힌 강아지의 조명 색을 재면서 코를 보는지"""
        job = Job(
            {},
            {},
            dict(
                breeds=[(n, 9.0 - 9 * i) for i, n in enumerate(breeds)],
                white=-3.0,
                shade=0.2,
                one=1.0,
            ),
            {},
        )
        body = mock.Mock(NOSE=np.zeros(3), NOSE_S=(1.0,))
        with mock.patch.object(white, "cast") as cast:
            paint.light_color(job, "사진", None, AHEAD, body)
        return len(cast.call_args.args) > 1

    def test_brown_nose_is_not_a_yellow_light(self):
        """코가 갈색인 비즐라에서 코의 색을 조명으로 보고 빼면 적갈색 털이 연한 노란색이 된다"""
        self.assertTrue(self.seen("labrador retriever"))
        self.assertFalse(self.seen("vizsla"))
        self.assertTrue(self.seen("labrador retriever", "vizsla"))

    def test_golden_fur_is_not_a_yellow_light(self):
        """사진을 꽉 채운 황금색 푸들. 회색 바닥은 회색으로 찍혔으니 조명이 노란 것이 아니다. 바닥까지 누러면 조명이다"""
        dog = np.zeros((120, 120), bool)
        dog[10:110, 10:110] = True
        photo = lambda floor: np.where(dog[..., None], (205, 160, 90), floor).astype(np.uint8)
        blue = lambda floor, colored: white.cast(photo(floor), dog=dog, colored=colored)[0][2]
        self.assertAlmostEqual(blue((120, 120, 120), 1.0), 1.0, delta=0.02)
        self.assertGreater(blue((150, 120, 70), 1.0), 1.06)
        # 흰 털인 강아지가 누렇게 찍혔으면 털에 도는 색이 조명이다
        self.assertGreater(blue((120, 120, 120), 0.0), 1.06)


if __name__ == "__main__":
    unittest.main()
