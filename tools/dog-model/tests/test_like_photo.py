"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

AI 모델과 사진 없이, 색만 있는 가짜 털로 '사진 색에 맞추기'가 지켜야 할 것을 확인한다."""

import unittest

import numpy as np

from dog_maker import like_photo as lp
from dog_maker.stand import trunk_of

WHITE, TAN, BLACK, BLUE = (84, 0, 3), (60, 12, 32), (12, 0, 1), (45, 0, -22)
ALL = tuple(range(len(lp.ZONES)))


def patches(*parts):
    """(색, 부위 이름들이나 None, 개수)를 이어 붙인 (색, 부위의 비중). 색은 조금씩 다르다"""
    colors, zones = [], []
    noise = np.random.default_rng(0)
    for color, names, count in parts:
        at = [lp.ZONES.index(n) for n in names] if names else ALL
        colors.append(color + noise.normal(0, 1.0, (count, 3)))
        zones.append(np.eye(len(lp.ZONES))[np.resize(at, count)])
    return np.concatenate(colors), np.concatenate(zones)


def moved(photo, made, white=0.0, only=0.0):
    """사진(photo)에 맞춘 뒤 3D(made)의 색"""
    color, zone = patches(*made)
    move = lp.moves(*patches(*photo), color, zone, np.ones(len(color)), color, white, only)[0]
    return color + move


class LikePhoto(unittest.TestCase):
    def test_a_pugs_ears_are_black_and_the_neck_behind_is_not(self):
        """귀에 묻은 몸 색은 검게, 귀 뒤에 찍힌 검은 자국은 목 색이 된다. 주둥이와 목은 그대로 둔다"""
        parts = (  # 부위, 앞뒤 자리, 전 색, 바뀐 색
            ("귀", -0.19, BLACK, BLACK),
            ("귀", -0.19, BLACK, BLACK),
            ("귀", -0.19, TAN, BLACK),
            ("주둥이", -0.23, BLACK, BLACK),
            ("목·가슴", -0.12, TAN, TAN),
            ("볼", -0.165, BLACK, TAN),
        )
        zone = np.repeat(np.eye(len(lp.ZONES))[[lp.ZONES.index(p[0]) for p in parts]], 200, 0)
        root = np.repeat([[0.03, p[1], 0.33] for p in parts], 200, 0)
        before, after = (np.repeat([p[i] for p in parts], 200, 0).astype(float) for i in (2, 3))
        for much, goal in ((1.0, after), (0.0, before)):
            now = lp.lab(lp.black_ears(lp.unlab(before), root, zone, much))
            np.testing.assert_allclose(now, goal, atol=1)

    def test_lab_goes_there_and_back(self):
        light = np.random.default_rng(1).random((50, 3))
        np.testing.assert_allclose(lp.unlab(lp.lab(light)), light, atol=1e-6)

    def test_screen_goes_there_and_back(self):
        light = np.random.default_rng(1).uniform(0.05, 0.9, (50, 3))
        np.testing.assert_allclose(lp.on_screen(lp.off_screen(light)), light, atol=0.02)

    def test_whitened_fur_becomes_tan_again(self):
        pale = (82, 5, 14)
        now = moved([(TAN, None, 600)], [(pale, None, 6000)])
        np.testing.assert_allclose(np.median(now, 0), TAN, atol=2)

    def test_white_dog_stays_white_in_warm_shade(self):
        """노란 불빛의 그늘에서 찍은 흰 강아지가 베이지색이 되지 않는다"""
        now = moved([((52, 4, 14), None, 600)], [(WHITE, None, 6000)], white=1.0, only=1.0)
        self.assertGreater(np.median(now[:, 0]), 80)
        self.assertLess(np.median(now[:, 2]), 8)

    def test_white_legs_of_a_tan_dog_stay_white(self):
        """사진에서는 흰 다리가 그늘져 베이지색으로 찍혔다"""
        photo = [(TAN, ["등", "옆구리"], 400), ((66, 3, 12), ["다리", "발"], 200)]
        made = [(TAN, ["등", "옆구리"], 4000), (WHITE, ["다리", "발"], 2000)]
        now = moved(photo, made, white=1.0)
        np.testing.assert_allclose(np.median(now[4000:], 0), WHITE, atol=3)

    def test_small_tan_feet_of_a_black_dog_stay_tan(self):
        now = moved([(BLACK, None, 600)], [(BLACK, None, 6000), (TAN, ["발"], 500)])
        np.testing.assert_allclose(np.median(now[6000:], 0), TAN, atol=3)

    def test_brown_painted_foot_becomes_white(self):
        photo = [(TAN, ["등", "옆구리"], 400), (WHITE, ["발"], 60)]
        made = [(TAN, ["등", "옆구리"], 4000), (WHITE, ["발"], 700), (TAN, ["발"], 300)]
        now = moved(photo, made, white=1.0)
        self.assertGreater(np.median(now[4700:, 0]), 75)

    def test_fur_is_never_blue_or_green(self):
        now = lp.fur_only(np.array([BLUE, (60, -20, 10), TAN], float))
        self.assertTrue((now[:, 1:] >= -1.5).all())
        np.testing.assert_allclose(now[2], TAN)

    def test_photos_of_one_dog_get_the_same_light(self):
        color, zone = patches((TAN, None, 300), ((40, 12, 32), None, 300))
        photo = np.repeat([0, 1], 300)
        now = lp.same_light(color, zone, photo)
        self.assertLess(abs(np.median(now[:300, 0]) - np.median(now[300:, 0])), 1)

    def test_grey_patch_on_a_white_face_becomes_white(self):
        """그늘에서 찍힌 흰 강아지의 볼에 회색 얼룩이 남지 않는다. 회색 얼굴의 다른 강아지는 그대로 둔다"""
        made = [(WHITE, None, 6000), ((55, 0, 2), ["볼"], 400)]
        photo = [((70, 0, 2), None, 600)]
        self.assertGreater(np.median(moved(photo, made, 1.0, 1.0)[6000:, 0]), 74)

    def test_shaded_side_of_a_one_colored_dog_is_lifted(self):
        """한 가지 색 강아지의 가슴이 그늘져 찍혀도 등과 같은 털이다"""
        photo = patches((TAN, ["등"], 100), ((30, 5, 6), ["목·가슴"], 100))
        now = np.median(lp.even_shade(*photo, 1.0)[100:], 0)
        self.assertGreater(now[0], 45)
        self.assertGreater(now[2], 18)
        np.testing.assert_allclose(lp.even_shade(*photo, 0.0), photo[0])

    def test_a_dark_blotch_on_a_one_colored_dog_is_lifted(self):
        zone = np.zeros((400, len(lp.ZONES)), np.float32)
        zone[:, lp.ZONES.index("목·가슴")] = 1
        calm = np.tile([55.0, 18, 35], (400, 1))
        calm[:40, 0] = 30
        root = np.zeros((400, 3))
        photo_zone = zone[:50].copy()
        seen = np.tile([55.0, 18, 35], (50, 1))
        move = lp.shade_stains(calm, calm, seen, photo_zone, root, zone, 1.0)
        self.assertGreater(move[:40, 0].min(), 18)
        self.assertLess(np.abs(move[40:]).max(), 0.5)
        # 무늬가 있는 강아지는 그대로 둔다
        self.assertEqual(
            np.abs(lp.shade_stains(calm, calm, seen, photo_zone, root, zone, 0.0)).max(), 0
        )

    def test_pale_chest_hair_is_painted_only_when_the_photo_has_it(self):
        zone = np.zeros((600, len(lp.ZONES)), np.float32)
        zone[:, lp.ZONES.index("목·가슴")] = 1
        root = np.tile([0.0, -0.1, 0.2], (600, 1))
        normal = np.zeros((600, 3))
        normal[:300, 1], normal[300:, 1] = -1, 1  # 앞을 보는 가슴 절반, 뒤를 보는 절반
        goal = np.tile([53.0, 20, 40], (600, 1))
        photo_zone = zone[:100].copy()
        plain = np.tile([53.0, 20, 40], (100, 1))
        pale = plain.copy()
        pale[:25] = [82, 9, 27]
        out = lp.feathers(goal, pale, photo_zone, zone, root, normal, 1.0)
        self.assertGreater(out[:300, 0].mean(), 70)
        self.assertLess(np.abs(out[300:] - goal[300:]).max(), 0.5)
        same = lp.feathers(goal, plain, photo_zone, zone, root, normal, 1.0)
        self.assertLess(np.abs(same - goal).max(), 0.5)

    def test_sky_on_a_black_nose_bridge_is_not_white_fur(self):
        """검은 콧등에 비친 하늘빛은 흰 털이 아니다. 푸르스름하지 않으면 정말 흰 털이니 둔다"""
        calm, zone = patches((BLACK, None, 6000), ((70, 0, 1), ["주둥이"], 300))
        up = np.ones(len(calm), np.float32)
        for blue, there in ((1.0, True), (0.0, False)):
            seen, photo_zone = patches((BLACK, None, 600), (BLUE, ["주둥이"], 60))
            sky = np.r_[np.zeros(600), np.full(60, blue)]
            lit, black = lp.gloss(calm, zone, up, up, seen, sky, photo_zone, 0.0)
            self.assertEqual(np.median(lit[6000:]) > 0.5, there)
            self.assertLess(lit[:6000].max(), 0.1)
            np.testing.assert_allclose(black, BLACK, atol=3)

    def test_hair_in_the_shade_keeps_its_tint(self):
        """닿을 수 없는 밝기를 바라면 색을 자르지 않고 어둡게 한다(주황 얼룩)"""
        want = np.repeat([[0.75, 0.55, 0.35]], 3, 0)
        light = np.array([[1.0] * 3, [0.6] * 3, [0.4] * 3])
        hair = lp.hair_color(want, light, np.zeros((3, 3)))
        self.assertLessEqual(hair.max(), 1.001)
        shown = lp.on_screen(hair * light)
        np.testing.assert_allclose(shown[0], want[0], atol=0.02)
        ratio = shown / shown.max(1, keepdims=True)
        np.testing.assert_allclose(ratio, np.repeat(ratio[:1], 3, 0), atol=0.03)


class Trunk(unittest.TestCase):
    def dog(self, thick):
        """몸통(길이 200, 굵기 thick)과 다리 둘"""
        mask = np.zeros((300, 400), bool)
        mask[60 : 60 + thick, 100:300] = True
        mask[60:220, 120:140] = mask[60:220, 260:280] = True
        return mask

    def test_thickness_and_height(self):
        for thick in (60, 90):
            deep, high = trunk_of(self.dog(thick), 270, 130)
            self.assertAlmostEqual(deep, thick / 200, delta=0.02)
            self.assertAlmostEqual(high, (160 - thick) / 200, delta=0.02)

    def test_either_way_round(self):
        self.assertAlmostEqual(trunk_of(self.dog(80)[:, ::-1], 129, 269)[0], 0.4, delta=0.02)

    def test_cut_off_body_is_not_measured(self):
        self.assertIsNone(trunk_of(self.dog(80)[:, 110:], 160, 20))


if __name__ == "__main__":
    unittest.main()
