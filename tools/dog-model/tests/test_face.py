"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

사진 없이 품종 표의 값만으로 얼굴을 만들어, 모든 견종의 입과 귀가 지켜야 할 것을 확인한다."""

import copy
import unittest
from unittest import mock

import numpy as np

from dog_maker import like_photo as lp
from dog_maker import shape
from dog_maker.anydog import Any
from dog_maker.body import color_skin, make_body
from dog_maker.refine import ear_fluff
from dog_maker.table import T

BULLDOGS = ("french bulldog", "English bulldog", "pug", "boston terrier", "boxer")
HANGING = ("great dane", "basset hound", "bloodhound", "saint bernard", "bullmastiff")


def load(name):
    dog = Any().load(copy.deepcopy(T[name]))
    shape.use(dog)
    return dog


def lip(dog, x):
    """앞에서 본 윗입술 끝선의 높이(m)"""
    front = dog.P["ny"] + 0.012
    return float(dog.edge(np.array([[x, front, 0.0]], np.float32))[0])


class Mouth(unittest.TestCase):
    def test_bulldog_lips_part_under_the_nose(self):
        """두 쪽이 코 바로 밑에서 갈라져 양옆으로 길게 처진다. 바깥쪽 끝은 다시 둥글게 올라가기도 한다"""
        for name in BULLDOGS:
            with self.subTest(name):
                dog = load(name)
                width, _, apex = dog.muzzle()
                line = [lip(dog, x) for x in np.linspace(0.004, 0.62 * width, 8)]
                self.assertTrue(np.all(np.diff(line) < 0))
                lowest = min(lip(dog, x) for x in np.linspace(0.004, 0.9 * width, 20))
                self.assertGreater(line[0] - lowest, 0.009 * dog.P.get("mh", 1.0))
                self.assertLess(dog.P["nz"] - apex, 0.030)

    def test_a_pugs_muzzle_is_shorter_than_a_bulldogs(self):
        """퍼그의 윗입술은 불독처럼 길게 처지지 않는다"""
        drop = {}
        for name in ("pug", "English bulldog"):
            dog = load(name)
            drop[name] = dog.P["nz"] - min(lip(dog, x) for x in np.linspace(0.004, 0.02, 20))
        self.assertLess(drop["pug"], 0.85 * drop["English bulldog"])

    def test_folds_beside_a_bulldog_nose_only(self):
        for name in (*BULLDOGS, "labrador retriever", "great dane"):
            with self.subTest(name):
                dog = load(name)
                at = np.array([[0.70 * 0.0235 * dog.P["mw"], -0.235, dog.P["nz"]]], np.float32)
                deep = float(dog.cheek_fold(at)[0]) if dog.P.get("lam", 0) else 0.0
                self.assertEqual(deep > 0.5, name in BULLDOGS)

    def test_every_breed_has_a_chin_behind_the_lips(self):
        """입을 다물면 아래턱은 윗입술보다 뒤에 있고, 입술이 갈라진 가운데로는 턱이 보인다"""
        for name in T:
            with self.subTest(name):
                dog = load(name)
                front, low, high, half = dog.JAW
                self.assertGreater(front, dog.P["ny"])
                self.assertGreater(half, 0.006)
                self.assertLess(low, lip(dog, 0.0) - 0.006)
                self.assertGreater(high, lip(dog, 0.0))

    def test_hanging_lips_open_gradually(self):
        """가운데만 좁게 파이면 턱이 없는 강아지로 보인다"""
        for name in HANGING:
            with self.subTest(name):
                dog = load(name)
                near, far = (lip(dog, 0.0) - lip(dog, x) for x in (0.006, 0.013))
                self.assertGreater(near, 0.003)
                self.assertGreater(far - near, 0.002)

    def test_lips_are_hidden_only_by_long_hair(self):
        for name, hidden in {
            "pomeranian": False,
            "siberian husky": False,
            "beagle": False,
            "golden retriever": False,
            "french bulldog": False,
            "bichon frise": True,
            "shih tzu": True,
            "miniature schnauzer": True,
        }.items():
            with self.subTest(name):
                self.assertEqual(load(name).HUSH > 0, hidden)

    def test_spitz_has_no_beard(self):
        for name in ("pomeranian", "samoyed", "japanese spitz", "siberian husky"):
            with self.subTest(name):
                self.assertLess(np.mean(load(name).FUR["L"][6]), 0.007)


class Ears(unittest.TestCase):
    def test_prick_ear_narrows_to_the_head(self):
        """밑동 바깥쪽이 넓은 채로 잘리면 귀 밑이 네모나게 튀어나온다"""
        base, tip = np.array([0.03, -0.18, 0.37]), np.array([0.05, -0.18, 0.43])
        side = np.array([0.95, 0, -0.32])

        def reach(pinch, along):
            """귀의 가운데 줄에서 바깥 가장자리까지(m)"""
            b = np.linspace(0, 0.04, 161)
            p = (base + (tip - base) * along + side * b[:, None]).astype(np.float32)
            solid = shape.blade(p, base, tip, (0.38, -1, 0.02), 0.022, 0.0044, 0, 0, 0.56, pinch)
            return b[solid < 0].max()

        self.assertLess(reach(0.8, -0.15), 0.7 * reach(0.0, -0.15))
        self.assertAlmostEqual(reach(0.8, 0.5), reach(0.0, 0.5), delta=0.001)

    def test_ears_of_a_round_cut_pomeranian_sit_apart(self):
        """머리털을 둥글게 깎으면 귀가 드러난다. 가운데에 곧게 서 있으면 토끼 귀로 보인다"""
        low, far = [], []
        for cut in (0, 1.5):
            look = copy.deepcopy(T["pomeranian"])
            look["coat"].update(round=cut, ball=(0.024, 0.024))
            dog = Any().load(look)
            low.append(dog.EAR_TIP[2])
            far.append(dog.EAR_TIP[0])
        self.assertLess(low[1], low[0] - 0.004)
        self.assertGreater(far[1], far[0] + 0.008)


class Body(unittest.TestCase):
    def test_making_the_body_does_not_change_the_dog(self):
        """몸의 나머지를 만드는 동안 옆에서 같은 품종 값을 읽으며 털을 심는다. 그사이에 값이 바뀌면 털이 만들 때마다 다르게 난다"""
        dog = load("beagle")
        bare = make_body(dog)
        with mock.patch.object(Any, "__setattr__", side_effect=AssertionError("품종 값을 고쳤다")):
            body = color_skin(dog, bare)
        self.assertLess({"Skin", "Grid", "Nose", "Claws", "Eye"}, set(body))


class Undercoat(unittest.TestCase):
    CHEEK = np.array([[0.055, -0.170, 0.345]], np.float32)

    def test_cheeks_are_filled_only_when_the_photo_has_thick_hair(self):
        """심은 털은 누워서 잰 두께만큼 부풀지 않는다. 속털만큼은 살로 채워야 시바견 얼굴이 사진만큼 넓다"""
        dog = load("shiba inu")
        self.assertEqual(float(np.max(dog.under(self.CHEEK))), 0)
        bare = float(np.min(dog.bones(self.CHEEK)[0]))
        dog.V["ruff"] = dict(puff=0.012)
        self.assertGreater(float(dog.under(self.CHEEK)[0]), 0.006)
        self.assertLess(float(np.min(dog.bones(self.CHEEK)[0])), bare - 0.004)

    def test_thin_hair_on_the_jaw_is_filled_less(self):
        """시바견의 볼은 통통하지만 턱까지 똑같이 채우면 얼굴이 네모나다"""
        dog = load("shiba inu")
        jaw = np.array([[0.045, -0.170, 0.300]], np.float32)
        filled = []
        for low in (0.030, 0.012):
            dog.V["ruff"] = dict(puff=0.012, side=0.030, prof=[0.02, 0.03, 0.030, low, low])
            filled.append(float(dog.under(jaw)[0]))
        self.assertLess(filled[1], 0.7 * filled[0])

    def test_eyes_and_muzzle_are_not_filled(self):
        dog = load("shiba inu")
        dog.V["ruff"] = dict(puff=0.012)
        front = np.array([dog.EYE, [0.012, -0.262, dog.P["nz"]]], np.float32)
        np.testing.assert_allclose(dog.under(front), 0, atol=1e-6)

    def test_poodle_ears_hang_apart_from_the_head(self):
        """귀가 머리에 묻히면 푸들이 아니라 비숑으로 보인다"""
        side = np.stack(np.meshgrid(np.linspace(0.03, 0.10, 71), np.linspace(0.22, 0.36, 71)), -1)
        at = np.insert(side.reshape(-1, 2), 1, -0.176, axis=1).astype(np.float32)
        area = []
        for ears in (None, (1.0, 0.040, 1.0)):
            look = copy.deepcopy(T["toy poodle"])
            look["coat"].update(round=2, ball=(0.024, 0.024), ears=ears)
            dog = Any().load(look)
            shape.use(dog)
            area.append(int((dog.ear_field(at) < 0).sum()))
        self.assertGreater(area[1], 1.5 * area[0])

    def test_ear_root_is_not_higher_than_the_head(self):
        """말티즈와 말티푸의 귀뿌리에 섞인 머리털로 귀를 부풀리면 양 갈래 머리가 된다. 한 공으로 깎은 푸들은 둔다"""
        seen = np.float32([0.030, 0.025, np.nan, 0.012])
        root, *_, tip = ear_fluff(seen, ball=False)
        self.assertLess(root, 0.010)
        self.assertAlmostEqual(tip, 0.012, 4)
        self.assertGreater(ear_fluff(seen, ball=True)[0], 0.025)
        self.assertIsNone(ear_fluff(np.float32([np.nan, 0.01, np.nan, np.nan]), ball=False))


class Stains(unittest.TestCase):
    WHITE, DARK, BROWN = ([0.75, 0.72, 0.68], [0.03, 0.025, 0.02], [0.28, 0.15, 0.07])

    def coat(self, *colors, n=200):
        return np.repeat(np.array(colors, float), n, 0)

    def test_dark_ear_root_on_a_white_head_is_a_shadow(self):
        full = self.coat(self.DARK, self.WHITE)
        near = np.arange(400) < 200
        out = lp.lone_dark(full, near, ~near)
        np.testing.assert_allclose(out[near], full[~near], atol=0.02)
        np.testing.assert_array_equal(out[~near], full[~near])

    def test_dark_ear_root_beside_dark_hair_stays(self):
        full = self.coat(self.DARK, self.WHITE, self.DARK)
        near = np.arange(600) < 200
        np.testing.assert_allclose(lp.lone_dark(full, near, ~near), full, atol=0.01)

    def test_chest_hair_on_the_chin(self):
        parts = np.repeat(np.arange(3), 200)
        jaw, lip_, chest = (parts == k for k in range(3))
        out = lp.chin(self.coat(self.WHITE, self.DARK, self.WHITE), jaw, lip_, chest)
        np.testing.assert_allclose(out[jaw], out[lip_], atol=0.02)
        for colors in ((self.WHITE, self.WHITE, self.BROWN), (self.BROWN, self.DARK, self.WHITE)):
            full = self.coat(*colors)
            np.testing.assert_allclose(lp.chin(full, jaw, lip_, chest), full, atol=0.02)


if __name__ == "__main__":
    unittest.main()
