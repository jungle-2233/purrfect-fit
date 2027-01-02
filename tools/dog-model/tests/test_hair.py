"""털 길이, 처진 귀의 길이와 자리, 입, 잔털을 사진대로 만드는지. AI는 부르지 않는다."""

import copy
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace as Some
from unittest import mock

import numpy as np
from scipy.spatial.transform import Rotation

from dog_maker import bake, fit_face, hair, head_shape, refine, shape
from dog_maker.anydog import Any, longish
from dog_maker.table import T


def dog(name):
    return copy.deepcopy(T[name])


def load(name, **coat):
    values = dog(name)
    values["coat"] |= coat
    made = Any().load(values)
    shape.use(made)
    return made


body = lambda coat: float(np.mean(coat["L"][0]))


class Length(unittest.TestCase):
    def test_a_higher_score_makes_longer_hair(self):
        for name in ("poodle", "golden retriever", "yorkshire terrier"):
            with self.subTest(name):
                coat = dog(name)["coat"]
                short, usual, long = (body(hair.grown(coat, s)) for s in (-1.0, 0.0, 1.0))
                self.assertTrue(short < usual < long)

    def test_hair_is_never_more_than_three_times_off_the_breed(self):
        for name, values in T.items():
            with self.subTest(name):
                for score in (-9.0, 9.0):
                    self.assertLess(abs(np.log(hair.times(score, values["coat"]))), 1.11)

    def test_thick_fur_is_never_cut_down_to_the_skin(self):
        coat = dog("shiba inu")["coat"]
        cut = hair.grown(coat, -9.0)
        self.assertEqual(cut["type"], "dense")
        self.assertAlmostEqual(body(cut) / body(coat), hair.THIN, 5)

    def test_a_fluffy_puppy_does_not_get_floor_length_hair(self):
        for name in ("alaskan malamute", "maltese"):
            with self.subTest(name):
                coat = dog(name)["coat"]
                longest = max(hair.LONGEST, 1.3 * body(coat))
                self.assertLess(body(hair.grown(coat, 9.0)), longest + 1e-6)

    def test_a_round_face_keeps_its_length(self):
        """둥글게 깎은 얼굴은 윤곽에서 따로 재므로 여기서 또 고치지 않는다"""
        coat = dog("bichon frise")["coat"]
        self.assertTrue(coat.get("round"))
        grown = hair.grown(coat, 1.0)
        for i in hair.FACE:
            np.testing.assert_allclose(grown["L"][i], coat["L"][i])

    def test_a_clipped_bichon_keeps_its_plume(self):
        usual, clipped = T["bichon frise"]["coat"], hair.grown(T["bichon frise"]["coat"], -1.0)
        self.assertLess(np.mean(clipped["L"][0]), np.mean(usual["L"][0]))
        self.assertGreaterEqual(clipped["L"][8], usual["L"][8])

    def test_a_plush_labrador_gets_a_thick_coat(self):
        self.assertEqual(hair.grown(dog("labrador retriever")["coat"], 9.0)["type"], "dense")

    def test_the_breed_table_is_not_changed(self):
        before = dog("poodle")["coat"]["L"]
        hair.grown(T["poodle"]["coat"], 1.0)
        self.assertEqual(before, T["poodle"]["coat"]["L"])

    def test_an_unseen_head_is_read_from_the_body(self):
        n = len(hair.KNOWN["mu"]) // 2
        look = np.random.default_rng(1).normal(size=n)
        self.assertEqual(hair.seen(look, None), hair.seen(look, look))


class HangingEars(unittest.TestCase):
    def low(self, values):
        """귀털의 끝(모형의 z)"""
        face, ear = values["face"], values["ear"]
        long = face.get("el", ear["len"])
        return face.get("eh", ear["z"]) - long + 0.008 - 0.6 * np.mean(values["coat"]["L"][7])

    def test_ears_reach_as_far_as_on_the_photo(self):
        for name in ("beagle", "english cocker spaniel"):
            for more in (-0.03, 0.03):
                with self.subTest(name, more=more):
                    values = dog(name)
                    before = self.low(values)
                    refine.hang(values, (before - more, 1.0))
                    moved = before - self.low(values)
                    self.assertGreater(moved * np.sign(more), 0.010)
                    self.assertLess(moved * np.sign(more), 0.030)

    def test_a_small_difference_is_left_alone(self):
        values = dog("beagle")
        before = self.low(values)
        refine.hang(values, (before - 0.005, 1.0))
        self.assertAlmostEqual(self.low(values), before, places=6)

    def test_ears_move_to_where_the_side_photo_has_them(self):
        values = dog("labrador retriever")
        half = values["face"].get("ew", values["ear"]["wid"])
        start = values["face"].get("ey", 0.0)
        place = (refine.EAR_AT + start - 0.010, half, 1.0)
        refine.set_ears(values, place)
        self.assertAlmostEqual(values["face"]["ey"] - start, -0.007, places=5)

    def test_a_piece_of_an_ear_is_not_trusted(self):
        a, b = dog("labrador retriever"), dog("labrador retriever")
        refine.set_ears(a, (refine.EAR_AT + 0.05, 0.001, 1.0))
        refine.set_ears(b, None)
        self.assertEqual(a["face"]["ey"], b["face"]["ey"])

    def photo(self, inside):
        """귀가 inside(옆, 위)인 자리에서만 보이는 정면 사진"""
        seen = lambda photo, side: (
            None,
            np.where(
                inside(*np.meshgrid(head_shape.WIDE, head_shape.TALL, indexing="ij")), 1.0, 0.0
            ),
        )
        job = Some(found={"front": None}, cut={"front": lambda: Some(seen=[0])})
        with (
            mock.patch.object(head_shape, "Photo", lambda *_: None),
            mock.patch.object(head_shape, "_here", seen),
            mock.patch.object(head_shape, "_trust", lambda c: 1.0),
        ):
            return head_shape.ear_end(job, {"front": {}})

    def test_the_end_of_the_ear_is_measured(self):
        short, long = (
            self.photo(lambda x, z, low=low: (x > 0.05) & (x < 0.09) & (z < 0.02) & (z > low))
            for low in (-0.03, -0.06)
        )
        self.assertAlmostEqual(short[0] - long[0], 0.03, delta=0.006)
        self.assertEqual(long[1], 1.0)

    def test_an_ear_that_is_not_seen_is_not_measured(self):
        self.assertIsNone(self.photo(lambda x, z: np.zeros_like(x, bool)))


class Mouth(unittest.TestCase):
    def test_a_closed_mouth_is_deeper_than_the_open_one_it_is_made_with(self):
        """사진은 대개 입을 다물고 있다. 벌린 턱으로 맞추면 그 밑의 빈 곳까지 주둥이로 채운다"""
        made = load("labrador retriever")
        under = np.array([[0.0, made.P["ny"] + 0.020, made.JAW[2] - 0.003]], np.float32)
        self.assertLess(float(made.jaw(under, 0)[0]), 0)
        self.assertGreater(float(made.jaw(under, 1)[0]), 0)

    def test_only_long_muzzles_get_a_deep_throat(self):
        self.assertEqual(longish(-0.26), 0.0)
        self.assertEqual(longish(-0.30), 1.0)
        self.assertEqual(load("pug").DEEP, 0.0)
        self.assertGreater(load("borzoi").DEEP, 0.004)


class Neck(unittest.TestCase):
    def test_hair_leans_with_the_skin_it_grows_on(self):
        """화면은 몸을 치수에 맞출 때 털뿌리만 옮긴다. 목이 가늘어지면 누운 털이 살 속으로 들어가 회색 살이 보였다"""
        made = load("labrador retriever")
        r = np.random.default_rng(2)
        root = r.uniform((-0.08, -0.16, 0.20), (0.08, -0.08, 0.30), (200, 3)).astype(np.float32)
        pos = root[:, None] + np.linspace(0, 0.012, 5, dtype=np.float32)[:, None] * np.float32(
            (0, 0.3, -0.95)
        )
        made.cm, made.ratios, made.RISE = None, None, 0.0
        on = lambda part: np.tile(np.float32(np.array(shape.PARTS) == part), (len(root), 1))
        with mock.patch.object(bake, "stand", lambda p, *_: p * np.float32((0.9, 1, 1))):
            moved = bake._raised(root, pos, on("torso"))
            head = bake._raised(root, pos, on("skull"))
        np.testing.assert_allclose(moved[:, 0], root, atol=1e-7)
        np.testing.assert_allclose(
            moved - root[:, None], (pos - root[:, None]) * (0.9, 1, 1), atol=1e-6
        )
        np.testing.assert_allclose(
            head, pos
        )  # 둥글게 깎은 머리가 찌그러지지 않게 머리털은 그대로 둔다


class Stray(unittest.TestCase):
    def test_only_long_ungroomed_hair_has_stray_hairs(self):
        for name in ("labrador retriever", "pug", "bichon frise", "beagle"):
            self.assertEqual(load(name).WILD, 0.0, name)
        self.assertGreater(load("afghan hound").WILD, 0.0)
        rough = dog("afghan hound")["coat"]["L"]
        self.assertGreater(load("cairn terrier", type="wire", L=rough).WILD, 0.05)


class Ruler(unittest.TestCase):
    def test_longer_hair_on_the_photo_gives_a_bigger_number(self):
        """check/report.py가 쓰는 자. 사진의 털이 더 길어 보이면 0보다 크다"""
        sys.path.insert(0, str(Path(__file__).parents[1] / "check"))
        import ruler

        score = lambda look, texts: {t: look if t in ruler.FLUFFY else 0.0 for t in texts}
        with mock.patch.object(ruler.models, "match_texts", score):
            short, same, long = (ruler.hair_times([v], [2.0]) for v in (0.0, 2.0, 4.0))
        self.assertTrue(short < same < long)
        self.assertAlmostEqual(long - same, 2 * ruler.SLOPE)


class Camera(unittest.TestCase):
    """머리의 위쪽이 사진의 위쪽을 보는 카메라에서 시작해, 사진을 돌린 만큼을 견준다"""

    def turned(self, degrees):
        a = np.radians(degrees)
        level = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
        spin = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
        return np.r_[Rotation.from_matrix(spin @ level).as_rotvec(), 0, 0, 1]

    def test_a_level_face_is_not_lying(self):
        self.assertAlmostEqual(fit_face.lying(self.turned(0), 0), 0, 5)

    def test_a_face_tilted_as_much_as_its_eyes_is_not_lying(self):
        for roll in (-30, 30):
            self.assertAlmostEqual(fit_face.lying(self.turned(roll), roll), 0, 5)

    def test_an_upside_down_camera_is_wrong_only_for_an_upright_face(self):
        for roll, eyes, wrong in (
            (0, 0, False),
            (180, 0, True),
            (180, 180, False),
            (90, 90, False),
        ):
            with self.subTest(roll=roll, eyes=eyes):
                much = fit_face.upside_down(self.turned(roll), eyes)
                self.assertEqual(much > 0.5, wrong)

    def test_a_nose_between_the_eyes_is_a_raised_face_not_an_upside_down_one(self):
        left, right = np.array([84.0, 87]), np.array([214.0, 103])
        for nose, turned in (((150, 160), False), ((152, 92), False), ((150, 20), True)):
            for eyes in ((left, right), (right, left)):
                with self.subTest(nose=nose, first=eyes[0]):
                    first = fit_face.screen_order(np.array(eyes), np.array(nose, float))[0]
                    np.testing.assert_allclose(first, right if turned else left)

    def test_a_face_lying_down_with_level_eyes_is_wrong(self):
        for roll in (-60, 60):
            self.assertGreater(abs(fit_face.lying(self.turned(roll), 0)), 0.8)


if __name__ == "__main__":
    unittest.main()
