"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

검은 몸에 황갈색 점 무늬가 있는 강아지(닥스훈트, 로트와일러, 도베르만, 미니핀)의 무늬를 찾고 다시 놓는 일을,
AI 모델과 사진 없이 색만 있는 가짜 칸과 가짜 털로 확인한다."""

import unittest

import numpy as np

from dog_maker import like_photo as lp

WHITE, TAN, BLACK, GREY = (84, 0, 3), (46, 14, 26), (12, 0, 1), (34, 1, 3)
FADED = (44, 4, 9)  # 빛에 바랜 황갈색
NOSE = np.array([0.0, -0.30, 0.300])


def of(*parts):
    """(색, 부위, 개수)를 이어 붙인 (색, 부위의 비중). 색은 조금씩 다르다"""
    noise = np.random.default_rng(0)
    color = [c + noise.normal(0, 0.6, (n, 3)) for c, _, n in parts]
    zone = [np.tile(np.eye(len(lp.ZONES))[lp.ZONES.index(z)], (n, 1)) for _, z, n in parts]
    return np.concatenate(color), np.concatenate(zone)


def photo(**change):
    """검은 닥스훈트 사진 한 장의 칸. 부위의 색을 바꿀 수 있다"""
    look = {"정수리": BLACK, "귀": BLACK, "등": BLACK, "옆구리": BLACK, "목·가슴": BLACK}
    look |= {"주둥이": TAN, "볼": BLACK, "다리": BLACK, "발": TAN} | change
    color, zone = of(*((c, z, 60) for z, c in look.items()))
    return color, zone, np.zeros(len(color), int)


class Found(unittest.TestCase):
    def test_a_black_dog_with_a_tan_muzzle_and_feet_has_the_marks(self):
        much, chest, muzzle, warm = lp.tan_points(*photo())
        self.assertGreater(min(much, muzzle), 0.9)
        self.assertEqual(chest, 0)  # 사진에 가슴의 점이 없으면 그리지 않는다
        np.testing.assert_allclose(warm, TAN, atol=2)

    def test_marks_on_the_chest_are_noticed(self):
        color, zone, k = photo()
        chest = np.flatnonzero(zone[:, lp.ZONES.index("목·가슴")])
        color[chest[:6]] = TAN
        self.assertGreater(lp.tan_points(color, zone, k)[1], 0.9)

    def test_other_dogs_do_not(self):
        others = {
            "온몸이 검은 강아지": dict(주둥이=BLACK, 발=BLACK),
            "가슴과 발이 흰 검은 강아지": dict(주둥이=WHITE, 발=WHITE, **{"목·가슴": WHITE}),
            "가슴이 흰 세 가지 색 강아지": {"목·가슴": WHITE, "볼": TAN},
            "등이 황갈색인 강아지": dict(등=TAN, 옆구리=TAN, 정수리=TAN),
        }
        for name, change in others.items():
            with self.subTest(name):
                self.assertLess(lp.tan_points(*photo(**change))[0], 0.05)

    def test_each_photo_is_read_on_its_own(self):
        """주둥이가 그늘져 검게 찍힌 사진이 많아도, 또렷이 찍힌 한 장을 믿는다"""
        shade = photo(주둥이=BLACK, 발=BLACK)
        color, zone = (np.concatenate([a] * 3 + [b]) for a, b in zip(shade[:2], photo()[:2]))
        k = np.repeat(np.arange(4), len(shade[0]))
        self.assertGreater(lp.tan_points(color, zone, k)[0], 0.9)


class Painted(unittest.TestCase):
    def paint(self, *parts, marks=(1.0, 1.0, 1.0, np.array(TAN, float)), at=None, normal=None):
        """털마다 화면에 보이는 색(Lab). parts: (보이는 색, 부위, 개수)"""
        parts = (*parts, (BLACK, "정수리", 300))
        color, zone = of(*parts)
        light, shine = np.full((len(color), 3), 0.8), np.full(len(color), 0.01)
        full = lp.hair_color(lp.unlab(color), light, shine[:, None] * lp.KEY).astype(np.float32)
        place = np.tile([0.1, 0.0, 0.25], (len(color), 1)) if at is None else at(len(color))
        side = np.tile([0.0, -1.0, 0.0], (len(color), 1)) if normal is None else normal(len(color))
        out = lp.black_and_tan(full, light, shine, place, side, zone, NOSE, marks)
        seen = lp.lab(lp.on_screen(out * light + shine[:, None] * lp.KEY))
        return seen, zone, full, out

    def test_a_grey_brown_body_becomes_as_black_as_the_head(self):
        seen, zone, *_ = self.paint((GREY, "옆구리", 200), (GREY, "등", 200))
        body = zone[:, lp.ZONES.index("정수리")] < 0.5
        self.assertLess(seen[body, 0].mean(), seen[~body, 0].mean() + 8)

    def test_tan_legs_stay_tan(self):
        seen, zone, *_ = self.paint((TAN, "다리", 300))
        np.testing.assert_allclose(seen[:300].mean(0), TAN, atol=3)

    def test_faded_feet_become_tan(self):
        seen, *_ = self.paint((FADED, "발", 100), (TAN, "다리", 300))
        self.assertGreater(np.hypot(*seen[:100, 1:].mean(0)), 20)

    def test_two_soft_patches_are_placed_on_the_chest(self):
        x = np.linspace(-0.06, 0.06, 241)
        at = lambda n: np.c_[np.resize(x, n), np.full(n, -0.1), np.full(n, lp.CHEST_DOT[1])]
        seen, *_ = self.paint((BLACK, "목·가슴", 241), at=at)
        light = seen[:241, 0]
        for side in (-1, 1):
            self.assertGreater(light[np.abs(x - side * lp.CHEST_DOT[0]) < 0.003].mean(), 38)
        self.assertLess(light[np.abs(x) < 0.002].mean(), 18)  # 두 점 사이는 검다
        self.assertLess(np.abs(np.diff(light)).max(), 12)  # 가장자리가 스티커처럼 끊기지 않는다

    def test_sides_of_the_muzzle_are_tan_and_the_bridge_is_black(self):
        low = lambda n: np.tile([0.02, -0.28, NOSE[2] - 0.01], (n, 1))
        out = lambda n: np.tile([1.0, 0.0, 0.0], (n, 1))
        up = lambda n: np.tile([0.0, 0.0, 1.0], (n, 1))
        side = self.paint((BLACK, "주둥이", 100), at=low, normal=out)[0][:100, 0].mean()
        bridge = self.paint((BLACK, "주둥이", 100), at=low, normal=up)[0][:100, 0].mean()
        self.assertGreater(side, 35)
        self.assertLess(bridge, 15)

    def test_a_dog_without_the_marks_is_left_alone(self):
        *_, full, out = self.paint((GREY, "옆구리", 200), marks=lp.NO_MARKS)
        np.testing.assert_array_equal(full, out)


if __name__ == "__main__":
    unittest.main()
