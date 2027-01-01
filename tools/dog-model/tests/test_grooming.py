"""미용한 강아지: 품종 이름이 아니라 사진 속 미용대로 머리와 다리의 털을 만드는지, 털이 많아도 눈이 드러나는지."""

import copy
import unittest
from types import SimpleNamespace
from unittest import mock

import numpy as np

from dog_maker import fit_face, read_photos, refine, shape
from dog_maker.anydog import Any
from dog_maker.table import T


def coat(name, ball, drop=12.0):
    """그 품종으로 읽힌 강아지에게 고른 털. ball: 머리가 한 공으로 보이는 정도"""
    read = dict(
        breeds=[(name, 30.0)], ask=dict(ear=dict(drop=drop, prick=8.0)), photos={}, ball=ball
    )
    read["photos"]["front"] = dict(trust=1.0)
    with mock.patch.object(fit_face, "_tail_seen", return_value=(None, 0)):
        return fit_face.prior(read_photos.Job({}, {}, read, {}), None)["coat"]


class RoundCut(unittest.TestCase):
    def test_a_maltese_cut_like_a_bichon_gets_a_ball_head(self):
        for name in ("maltese", "maltese with long hair", "shih tzu", "bichon frise"):
            with self.subTest(name):
                self.assertEqual(coat(name, 1.4).get("round"), 2)

    def test_a_bichon_with_hanging_ears_does_not(self):
        self.assertEqual(coat("bichon frise", -1.3).get("round"), 1)
        self.assertEqual(coat("maltese", -1.3), coat("maltese", None))

    def test_an_unseen_head_follows_the_breed(self):
        self.assertEqual(coat("bichon frise", None).get("round"), 2)

    def test_curls_alone_are_not_a_ball(self):
        """골든두들은 정수리가 둥글어도 귀가 따로 늘어진다"""
        self.assertEqual(coat("goldendoodle", 1.75).get("round"), 1)
        self.assertEqual(coat("goldendoodle", 2.4).get("round"), 2)

    def test_curly_ears_hang_beside_a_head_that_is_not_quite_a_ball(self):
        """비숑으로 읽혀도 공 모양이 뚜렷하지 않고 곱슬이면, 귀가 조금만 벌어져도 따로 늘어뜨린다"""
        seen = np.array([0.025, 0.029, 0.035, 0.032, np.nan, np.nan])
        for ball, curly, apart in ((1.15, 1.75, 1.0), (1.43, -2.0, 0.0), (3.5, 1.2, 0.0)):
            with self.subTest(ball=ball, curly=curly):
                hang = refine.hanging(dict(ball=ball, curly=curly))
                self.assertAlmostEqual(refine.ears_apart(seen, hang)[0], apart, places=2)
        self.assertEqual(refine.hanging(dict(ball=None, curly=2.0)), 0.0)

    def test_wide_ears_are_apart_on_any_dog(self):
        seen = np.array([0.018, 0.019, 0.024, 0.048, 0.047, 0.018])
        apart, head, far, _ = refine.ears_apart(seen, 0.0)
        self.assertEqual(apart, 1.0)
        self.assertLess(head, far)
        self.assertEqual(refine.ears_apart(np.full(6, np.nan), 1.0)[0], 0.0)

    def test_dogs_that_are_not_groomed_are_left_alone(self):
        for name in ("chow chow", "labrador retriever", "great pyrenees"):
            with self.subTest(name):
                self.assertEqual(coat(name, 2.5), coat(name, None))


class Legs(unittest.TestCase):
    def job(self, wide):
        """정면으로 선 강아지: 너비가 wide(m)인 앞다리 둘. 카메라는 머리에서 1m 앞이고 1mm가 한 픽셀이다"""
        mask = np.zeros((600, 400), bool)
        mask[:300, 100:300] = True
        points, scores = np.zeros((17, 3), np.float32), np.zeros(17)
        for elbow, wrist, x in ((7, 9, 130), (8, 10, 270)):
            half = int(wide * 1000 / 2)
            mask[300:560, x - half : x + half] = True
            points[elbow, :2], points[wrist, :2] = (x, 320), (x, 520)
            scores[[elbow, wrist]] = 0.9
        dog = SimpleNamespace(mask=mask, points=points, scores=scores)
        at = np.array([0, 0, 0, 0, 0.0, 1.0])
        cam = dict(cam=at, f=1000.0, w=400, h=600)
        far = lambda *_: (np.zeros((1, 2)), np.array([1.0]))
        with mock.patch.object(refine, "proj", far):
            return refine.legs(SimpleNamespace(found=dict(front=dog)), dict(front=cam), 1.0)

    def test_leg_width_is_measured_on_the_photo(self):
        for wide in (0.04, 0.08):
            self.assertAlmostEqual(self.job(wide), wide, delta=0.002)

    def test_folded_legs_are_not_measured(self):
        dog = SimpleNamespace(
            mask=np.ones((100, 100), bool),
            points=np.full((17, 3), 50.0),
            scores=np.ones(17),
        )
        cam = dict(cam=np.array([0, 0, 0, 0, 0.0, 1.0]), f=1000.0, w=100, h=100)
        self.assertIsNone(refine.legs(SimpleNamespace(found=dict(front=dog)), dict(front=cam), 1.0))

    def test_thick_leg_hair_reaches_as_far_as_the_photo(self):
        hair = {}
        for thick in (0.008, 0.028):
            look = copy.deepcopy(T["bichon frise"])
            look["coat"]["legs"] = thick
            dog = Any().load(look)
            hair[thick] = float(np.mean(dog.FUR["L"][2]))
            self.assertGreater(hair[thick], 1.5 * thick)
        self.assertGreater(hair[0.028], 2 * hair[0.008])


class Eyes(unittest.TestCase):
    def test_black_rim_shows_only_among_long_hair(self):
        for name, bare in (("maltese", True), ("bichon frise", True), ("beagle", False)):
            with self.subTest(name):
                dog = Any().load(copy.deepcopy(T[name]))
                shape.use(dog)
                self.assertEqual(dog.EYE_RIM > 0, bare)

    def test_round_eyes_are_not_covered_by_the_brow(self):
        """사진에서 눈이 동그랗게 다 보이는 강아지는 눈썹 털이 눈을 덜 덮는다"""
        veil = {}
        for wide in (0.6, 0.95):
            dog = Any().load(copy.deepcopy(T["bichon frise"]) | {"open": wide})
            veil[wide] = dog.VEIL
        self.assertLess(veil[0.95], 0.4 * veil[0.6])


if __name__ == "__main__":
    unittest.main()
