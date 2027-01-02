"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

AI 모델과 사진 없이, 색만 있는 가짜 털로 '사진 색에 맞추기'가 지켜야 할 것을 확인한다."""

import unittest

import numpy as np

from dog_maker import like_photo as lp
from dog_maker import paint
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
        eye = np.float32((0.02, -0.21, 0.30))
        zone = np.repeat(np.eye(len(lp.ZONES))[[lp.ZONES.index(p[0]) for p in parts]], 200, 0)
        root = np.repeat([[0.03, p[1], 0.33] for p in parts], 200, 0)
        before, after = (np.repeat([p[i] for p in parts], 200, 0).astype(float) for i in (2, 3))
        for much, goal in ((1.0, after), (0.0, before)):
            now = lp.lab(lp.black_ears(lp.unlab(before), root, zone, much, eye))
            np.testing.assert_allclose(now, goal, atol=1.01)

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

    def test_sunlit_orange_fur_is_not_yellow(self):
        """주황 털이 햇빛에 빨강부터 끝까지 차서 노랗게 찍혔다(차우차우). 한 가지 색 강아지면 덜 밝은 털처럼 붉게 본다"""
        light = lp.unlab(np.repeat([(50, 34, 52), (88, 1, 45)], 200, 0).astype(float))
        seen, weight = lp.lab(light), np.ones(400)
        red = lambda solid: np.median(lp.burnt(light, seen, weight, solid)[200:, 1])
        self.assertGreater(red(1.0), 20)
        self.assertLess(red(0.0), 3)
        yellow = np.array([(88, 1, 45)], float)
        self.assertEqual(lp.fur_only(yellow, 1.0)[0, 2], 45)
        self.assertLess(lp.fur_only(yellow)[0, 2], 20)

    def test_grey_hair_of_a_grey_and_white_dog_stays(self):
        """흰 털과 회색 털 사이의 중간 밝기가 가장 많은 베들링턴 테리어. 흰 강아지라면 그늘이니 나누지 않는다"""
        color, zone = patches(
            ((90, 0, 0), None, 100), ((68, 0, 1), None, 200), ((45, 0, 3), None, 90)
        )
        many = lambda grey: len(lp.coats(color, zone.sum(1), grey))
        self.assertEqual((many(True), many(False)), (2, 1))

    def test_tan_patches_stay_between_white_and_dark_ears(self):
        """흰 몸에 연갈색 무늬와 짙은 귀가 있는 시추. 연갈색이 가장 많아도 셋을 따로 나눈다"""
        color, zone = patches(
            ((50, 3, 11), None, 400), ((74, 1, 6), None, 330), ((30, 5, 13), None, 240)
        )
        self.assertEqual(len(lp.coats(color, zone.sum(1), True)), 3)

    def test_photos_of_one_dog_get_the_same_light(self):
        color, zone = patches((TAN, None, 300), ((40, 12, 32), None, 300))
        photo = np.repeat([0, 1], 300)
        now = lp.same_light(color, zone, photo)
        self.assertLess(abs(np.median(now[:300, 0]) - np.median(now[300:, 0])), 1)

    def test_white_legs_in_the_shade_are_not_grey(self):
        """땅 쪽은 그늘이라 웰시코기의 흰 다리가 회색으로 찍힌다. 등도 회색인 허스키의 회색 다리는 그대로 둔다"""
        grey = (60, 0, 2)
        legs, leg_zone = patches((grey, ["다리"], 200))
        legs = legs + [lp.HIDDEN, 0, 0]
        white = ((92, 0, 2), ["목·가슴"], 60)
        corgi = patches((TAN, ["등"], 200), white, (grey, ["다리"], 60))
        husky = patches((grey, ["등"], 200), white, (grey, ["다리"], 60))
        self.assertGreater(np.median(lp.shaded_legs(legs, *corgi, leg_zone)[:, 0]) - lp.HIDDEN, 74)
        np.testing.assert_allclose(lp.shaded_legs(legs, *husky, leg_zone), legs)

    def test_tan_marks_are_lifted_when_even_white_fur_is_dim(self):
        """흰 털마저 회색으로 찍힌 어두운 사진의 시추. 황갈색 무늬도 흰 털만큼 어둡게 찍혔다"""
        dim, lit = ((74, 1, 5), ("등",), 60), ((90, 1, 5), ("등",), 60)
        tan = ((48, 6, 18), ("옆구리",), 60)
        gain = lambda *parts, white=1.0: lp.dim_white(patches(*parts)[0], np.ones(120), white)
        self.assertGreater(gain(dim, tan), 1.35)
        self.assertLess(gain(lit, tan), 1.02)
        self.assertEqual(gain(dim, tan, white=0.0), 1)
        self.assertEqual(gain(tan, tan), 1)

    def brows(self, face, legs, seen):
        """검은 이마의 털 색: 눈썹 자리와 그 밖. face·legs: 얼굴과 다리의 색, seen: 사진에서 본 눈썹 자리의 색"""
        eye = np.float32([0.022, -0.22, 0.33])
        x, up = np.meshgrid(np.linspace(-0.05, 0.05, 60), np.linspace(-0.01, 0.05, 40))
        skull = np.c_[x.ravel(), np.full(x.size, -0.22), eye[2] + up.ravel()]
        shown = np.concatenate([skull, np.zeros((400, 3))])
        part = np.r_[np.zeros(len(skull)), np.ones(200), np.full(200, 2)]
        color = np.concatenate(
            [np.repeat([c], n, 0) for c, n in ((BLACK, len(skull)), (face, 200), (legs, 200))]
        )
        spot = np.zeros(len(shown), bool)
        spot[: len(skull)] = np.hypot(np.abs(skull[:, 0]) - 0.018, up.ravel() - 0.0165) < 0.005
        photo = color.astype(float)
        photo[spot] = seen
        full = lp.unlab(color.astype(float))
        out = lp.brow_dots(
            full,
            shown,
            eye,
            *(part == i for i in range(3)),
            [(lp.unlab(photo), np.ones(len(shown)))],
        )
        now = lp.lab(out)
        return np.median(now[spot, 0]), np.median(now[(part == 0) & ~spot, 0])

    def test_black_and_tan_dogs_have_dots_above_the_eyes(self):
        """로트와일러와 검은 시바견의 눈썹 점. 다리가 흰 허스키, 사진에 점이 없는 강아지, 온통 검은 강아지에는 안 만든다"""
        dot, rest = self.brows(TAN, TAN, TAN)
        self.assertGreater(dot, 45)
        self.assertLess(rest, 16)
        for case in ((WHITE, WHITE, WHITE), (TAN, TAN, BLACK), (BLACK, BLACK, BLACK)):
            with self.subTest(case=case):
                self.assertLess(self.brows(*case)[0], 16)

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

    def test_back_of_a_one_colored_dog_is_not_a_red_band(self):
        """주황 포메라니안의 등이 목과 다리보다 훨씬 어둡고 붉으면 긴 털 사이로 붉은 띠처럼 보인다"""
        goal, zone = patches(((53, 14, 27), ["목·가슴", "다리"], 400), ((31, 22, 22), ["등"], 200))
        now = np.median(lp.soft_back(goal, zone, 1.0)[400:], 0)
        self.assertGreater(now[0], 39)
        self.assertLess(now[0], 48)
        self.assertLess(now[1], 19.5)
        np.testing.assert_allclose(lp.soft_back(goal, zone, 1.0)[:400], goal[:400])
        np.testing.assert_allclose(lp.soft_back(goal, zone, 0.0), goal)
        # 에어데일테리어의 검은 등은 무늬라서 그대로 둔다
        goal[400:] = BLACK
        np.testing.assert_allclose(lp.soft_back(goal, zone, 1.0), goal)

    def test_only_a_coat_that_is_red_all_over_is_deepened(self):
        """아이리시 세터는 진하게 하고, 목과 다리가 금빛인 주황 포메라니안은 그대로 둔다"""
        red, gold = (45, 24, 30), (53, 12, 30)
        for parts, deeper in (
            (((red, None, 600),), True),
            (((red, None, 390), (gold, None, 210)), False),
        ):
            seen, zone = patches(*parts)
            now = lp.deep_red(seen, seen, zone.sum(1), 1.0) - seen
            self.assertEqual(bool(np.abs(now).max() > 0.5), deeper)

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

    def test_a_cream_dog_in_the_shade_stays_cream(self):
        """그늘에서 찍힌 크림색 털은 색기도 옅게 찍힌다. 그 옅은 색기를 밝은 털에 그대로 옮기면 회색 강아지가 된다"""
        color, zone = patches(((81, 4, 19), None, 3000))
        photo = patches(((50, 0, 12), None, 60))
        make = lambda **k: color + lp.moves(*photo, color, zone, np.ones(3000), color, 1, 0, **k)[0]
        self.assertGreater(np.median(make(solid=1.0)[:, 2]), 14)
        self.assertLess(np.median(make()[:, 2]), 8)  # 흰 강아지의 누런 기운은 조명이다

    def test_blown_out_fur_is_not_a_white_patch(self):
        """햇빛에 날아간 자리는 털 색의 갈래가 아니다. 색기가 아주 없는 진짜 흰 털은 둔다"""
        coat, bright, snow = np.array([(65, 7, 35), (84, 2, 22), (88, 0, 4)], float)
        self.assertTrue(lp.glare(bright, coat))
        self.assertFalse(lp.glare(snow, coat))
        self.assertFalse(lp.glare(coat, coat))

    def test_shade_of_a_one_colored_dog_is_not_purple(self):
        """초콜릿색 강아지의 그늘에 비친 하늘빛이 자줏빛 얼룩으로 남지 않는다. 두 가지 색 강아지는 건드리지 않는다"""
        coat, _ = patches(((40, 14, 22), None, 3000), ((28, 12, -4), None, 300))
        full = lp.unlab(coat)
        self.assertGreater(np.median(lp.lab(lp.one_hue(full, 1.0, 1.0))[3000:, 2]), 6)
        np.testing.assert_array_equal(lp.one_hue(full, 0.0, 1.0), full)

    def test_shine_on_a_smooth_coat_is_calmed(self):
        coat, _ = patches(((40, 14, 22), None, 3000), ((66, 4, 9), None, 300))
        shine = lambda short: np.median(lp.lab(lp.one_hue(lp.unlab(coat), 1.0, short))[3000:], 0)
        self.assertLess(shine(1.0)[0], 52)
        self.assertGreater(shine(1.0)[2], 14)
        self.assertGreater(shine(0.0)[0], 64)  # 긴 털에서 밝은 곳은 옅은 가슴 털일 수 있다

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


class Chin(unittest.TestCase):
    """갈색 주둥이 털 사이에 햇빛 받은 하얀 털이 몇 올 섞인 사진"""

    RED, PALE = (0.40, 0.22, 0.13), (0.85, 0.80, 0.76)

    def chin(self, white, pale=40):
        near = np.array([[self.PALE] * pale + [self.RED] * (110 - pale)], np.float32)
        return paint.lip(near, np.zeros(1), white)[0]

    def test_a_dog_without_white_hair_gets_no_white_chin(self):
        np.testing.assert_allclose(self.chin(white=-1.5), self.RED, atol=0.02)

    def test_a_dog_with_white_hair_keeps_it(self):
        np.testing.assert_allclose(self.chin(white=0.5), self.PALE, atol=0.02)

    def test_a_pale_muzzle_stays_pale(self):
        np.testing.assert_allclose(self.chin(white=-1.5, pale=110), self.PALE, atol=0.02)


if __name__ == "__main__":
    unittest.main()
