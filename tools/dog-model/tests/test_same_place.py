"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

사진 없이, 둥근 가짜 얼굴로 '자리마다 사진의 같은 자리 색과 맞추기'와 얼굴의 색 고치기가 지켜야 할 것을 확인한다."""

import unittest
from types import SimpleNamespace

import numpy as np

from dog_maker import like_photo as lp
from dog_maker import paint
from dog_maker.same_place import match

WHITE, FAWN, BLACK, RED = (86, 0, 4), (66, 9, 26), (16, 1, 2), (40, 24, 30)
N = 6000


def face():
    """반지름 8cm인 공의 겉면: 털이 난 자리와 겉면의 방향"""
    way = np.random.default_rng(0).normal(0, 1, (N, 3))
    way /= np.linalg.norm(way, axis=1)[:, None]
    return (0.08 * way).astype(np.float32), way.astype(np.float32)


def fixed(
    made,
    seen,
    white=0.0,
    solid=0.0,
    tilt=0.0,
    facing=1.0,
    eye=None,
    sure=1.0,
    lips=0.0,
    photos=1,
    masked=0.0,
):
    """made: 만든 털 색, seen: 사진에서 본 색(둘 다 Lab) → 맞춘 뒤 화면에 보이는 색"""
    root, normal = face()
    light, shine = np.full((N, 3), 1.0), np.zeros(N)
    bright = np.asarray(seen, float) + np.c_[tilt * normal[:, 0], np.zeros((N, 2))]
    photo = (lp.unlab(bright), np.full(N, sure), np.full(N, facing))
    hair = lp.hair_color(
        lp.unlab(np.asarray(made, float) - [lp.HIDDEN, 0, 0]), light, shine[:, None]
    )
    cells = (bright, np.ones(N))
    out = match(
        hair,
        light,
        shine,
        root,
        normal,
        np.ones(N, bool),
        [photo] * photos,
        white,
        cells,
        solid,
        eye,
        lips=lips,
        masked=masked,
    )
    return lp.lab(lp.on_screen(out * light)) + [lp.HIDDEN, 0, 0]


def painted(base, spot, where):
    out = np.repeat([base], N, 0).astype(float)
    out[where] = spot
    return out


class SamePlace(unittest.TestCase):
    def setUp(self):
        self.root, _ = face()
        self.lips = (self.root[:, 1] < -0.055) & (self.root[:, 2] < 0.01)
        self.inside = (self.root[:, 1] < -0.065) & (self.root[:, 2] < 0)

    def test_wiped_black_lips_come_back(self):
        """그늘을 지우다가 함께 지워진 복서의 검은 입술"""
        now = fixed(painted(FAWN, FAWN, self.lips), painted(FAWN, BLACK, self.lips))
        self.assertLess(np.median(now[self.inside, 0]), 30)
        far = self.root[:, 1] > 0
        np.testing.assert_allclose(np.median(now[far], 0), FAWN, atol=4)

    def test_black_sides_of_drooping_lips(self):
        """정면 사진에 비껴 찍힌 입술 옆은 보통 안 믿지만, 처진 입술이면 거기까지 검다. 벌린 입의 이빨처럼 더 밝은 것은 안 따른다"""
        _, normal = face()
        eye, facing = np.float32([0.03, -0.01, 0.03]), np.clip(-normal[:, 1], 0, 1)
        black = (np.abs(normal[:, 0]) > 0.55) & (self.root[:, 2] < 0.012)
        side = (
            (np.abs(normal[:, 0]) > 0.75) & (self.root[:, 2] < -0.005) & (self.root[:, 2] > -0.035)
        )
        side &= self.root[:, 1] < -0.025
        self.assertGreater(side.sum(), 40)
        photo = dict(facing=facing, sure=(facing > 0.75).astype(float), eye=eye)
        seen = painted(WHITE, BLACK, black)
        now = lambda made, seen, lips: np.median(fixed(made, seen, **photo, lips=lips)[side, 0])
        self.assertLess(now(painted(WHITE, WHITE, black), seen, 1.0), 40)
        self.assertGreater(now(painted(WHITE, WHITE, black), seen, 0.0), 75)
        floor = painted(
            WHITE, BLACK, black & (self.root[:, 0] > 0)
        )  # 한쪽만 검으면 뒤로 보이는 바닥이다
        self.assertGreater(now(painted(WHITE, WHITE, black), floor, 1.0), 75)
        self.assertLess(now(seen, painted(WHITE, WHITE, black), 1.0), 30)

    def test_light_from_one_side_is_not_a_marking(self):
        """창가에서 찍어 한쪽이 천천히 어두워지는 것은 털 색이 아니다"""
        now = fixed(painted(FAWN, FAWN, self.lips), painted(FAWN, FAWN, self.lips), tilt=20)
        left, right = (np.median(now[self.root[:, 0] * s > 0.05, 0]) for s in (-1, 1))
        self.assertLess(abs(left - right), 5)

    def test_yellow_lamp_does_not_paint_a_white_dog(self):
        warm = np.repeat([(78, 5, 16)], N, 0)
        now = fixed(painted(WHITE, WHITE, self.lips), warm, white=1.0)
        self.assertLess(np.median(now[:, 2]), 6)

    def test_grey_on_one_side_of_a_white_face_is_a_shadow(self):
        side = (self.root[:, 0] > 0.03) & (self.root[:, 1] < -0.02)
        grey = painted(WHITE, (52, 0, 2), side)
        now = fixed(grey, grey, white=1.0)
        self.assertGreater(np.median(now[side, 0]), 74)

    def test_same_grey_on_both_sides_is_a_marking(self):
        sides = (np.abs(self.root[:, 0]) > 0.03) & (self.root[:, 1] < -0.02)
        grey = painted(WHITE, (52, 0, 2), sides)
        now = fixed(grey, grey, white=1.0)
        self.assertLess(np.median(now[sides, 0]), 60)

    def test_blotches_of_a_one_colored_dog_are_evened(self):
        spot = self.root[:, 2] > 0.04
        blotch = painted(RED, (62, 24, 30), spot)
        now = fixed(blotch, blotch, solid=1.0)
        self.assertLess(np.median(now[spot, 0]) - np.median(now[~spot, 0]), 14)

    def test_pale_muzzle_of_a_golden_dog_stays(self):
        """햇빛은 위에서 온다. 눈 아래가 두 쪽 다 옅으면 털 색이고, 한쪽만 밝으면 햇빛이다"""
        eye, low = np.float32([0.03, -0.05, 0.03]), self.root[:, 2] < 0.0
        light = lambda spot: np.median(
            fixed(*[painted((52, 20, 34), (64, 12, 28), spot)] * 2, solid=1.0, eye=eye)[spot, 0]
        )
        self.assertGreater(light(low), 60)
        self.assertLess(light(low & (self.root[:, 0] > 0)), 59)

    def test_orange_face_brighter_in_every_photo(self):
        """주황 포메라니안: 사진마다 모두 3D보다 밝으면 햇빛이 아니라 색이 어둡게 칠해진 것이다. 한 장만으로는 모른다"""
        dark, seen = (painted(c, c, self.lips) for c in ((38, 18, 26), (48, 20, 29)))
        one, two = (np.median(fixed(dark, seen, photos=n)[:, 0]) for n in (1, 2))
        self.assertLess(one, 41)
        self.assertGreater(two, 43)

    def test_mask_and_white_cheeks_of_a_one_colored_dog_stay(self):
        """한 가지 색으로 고르게 하다가 퍼그의 검은 주둥이와 시바견의 흰 볼을 지우지 않는다"""
        for spot in (BLACK, WHITE):
            with self.subTest(spot=spot):
                two = painted(FAWN, spot, self.lips)
                now = fixed(two, two, solid=1.0)
                self.assertLess(abs(np.median(now[self.inside, 0]) - spot[0]), 9)
        wiped = fixed(painted(FAWN, FAWN, self.lips), painted(FAWN, BLACK, self.lips), solid=1.0)
        self.assertLess(np.median(wiped[self.inside, 0]), 34)

    def test_white_dog_against_a_window(self):
        """창문을 등지고 찍은 흰 포메라니안은 얼굴이 통째로 어둡게 찍힌다"""
        dim = painted((46, 0, 2), (46, 0, 2), self.lips)
        now = fixed(painted(WHITE, WHITE, self.lips), dim, white=1.0)
        self.assertGreater(np.median(now[:, 0]), 78)

    def test_eye_sockets_of_a_white_dog_are_shadows(self):
        eye = np.float32([0.035, -0.070, 0.015])
        near = (
            np.linalg.norm(np.c_[np.abs(self.root[:, 0]), self.root[:, 1:]] - eye, axis=1) < 0.012
        )
        seen = painted(WHITE, (56, 1, 3), near)
        plain = painted(WHITE, WHITE, near)
        self.assertLess(np.median(fixed(plain, seen, white=1.0)[near, 0]), 72)
        # 눈의 자리를 알려 주면 그늘로 본다. 얼굴은 반으로 접어서 견주니 오른쪽만 본다
        right = near & (self.root[:, 0] > 0)
        self.assertGreater(np.median(fixed(plain, seen, white=1.0, eye=eye)[right, 0]), 76)

    def test_tongue_on_one_side_of_a_white_muzzle(self):
        """혀를 내민 올드잉글리시시프도그의 수염 한쪽이 주황으로 찍힌다"""
        side = (self.root[:, 0] > 0.02) & (self.root[:, 1] < -0.02) & (self.root[:, 2] < -0.02)
        eye = np.float32([0.035, -0.070, 0.030])
        one = painted(WHITE, (68, 14, 26), side)
        self.assertLess(np.median(fixed(one, one, white=1.0, eye=eye)[side, 1]), 7)
        both = (
            (np.abs(self.root[:, 0]) > 0.02) & (self.root[:, 1] < -0.02) & (self.root[:, 2] < -0.02)
        )
        two = painted(WHITE, (68, 14, 26), both)
        self.assertGreater(np.median(fixed(two, two, white=1.0, eye=eye)[both, 1]), 10)

    def test_whole_face_painted_too_dark_or_too_grey(self):
        """얼굴 전체의 밝기 차이를 모두 빛으로 보면 골든 리트리버는 어둡고 검은 닥스훈트는 회색이 된다"""
        gold, red = (60, 14, 34), (48, 24, 34)
        for made, seen, low, high in (
            (np.subtract(gold, (9, 0, 0)), gold, 56, 63),
            ((42, 2, 4), (31, 2, 4), 29, 36),
            (np.subtract(red, (9, 0, 0)), red, 37, 42),  # 붉은 털은 햇빛에 원래보다 밝게 찍힌다
        ):
            with self.subTest(seen=seen):
                flat = [painted(c, c, self.lips) for c in (made, seen)]
                light = np.median(fixed(*flat)[:, 0])
                self.assertTrue(low < light < high, light)


class Colors(unittest.TestCase):
    def test_colored_coat_follows_the_brighter_photo(self):
        """어두운 방에서 찍은 사진이 섞이면 시바견이 회색으로 칙칙해진다"""
        bright, dull = np.array([62, 12, 32.0]), np.array([38, 6, 14.0])
        photo = np.repeat([0, 1], 300)
        color = np.where(photo[:, None] == 0, bright, dull)
        even = np.repeat([(bright + dull) / 2], 600, 0)
        move = lp.best_light(color, even, np.ones(600), photo)
        self.assertGreater(move[0], 4)
        self.assertGreater(move[2], 2)
        plain = color * [1, 0, 0]  # 희거나 검은 털은 옮기지 않는다
        move = lp.best_light(plain, even * [1, 0, 0], np.ones(600), photo)
        np.testing.assert_allclose(move, 0, atol=0.5)

    def test_blue_window_light_does_not_tint_an_apricot_coat(self):
        """푸른 창가 빛에 찍힌 사진은 노란 기운이 빠져 있다. 그 사진과 섞으면 살구색 푸들이 연보랏빛이 된다"""
        warm, cold = np.array([60, 7, 13.0]), np.array([60, 6, 3.0])
        photo = np.repeat([0, 1, 1], 200)
        color = np.where(photo[:, None] == 0, warm, cold)
        even = np.repeat([color.mean(0)], 600, 0)
        self.assertGreater(lp.best_light(color, even, np.ones(600), photo, 0.0)[2], 3.5)
        # 흰 털이 있는 강아지는 누런 사진을 따라가지 않는다
        self.assertLess(lp.best_light(color, even, np.ones(600), photo, 1.0)[2], 0.5)

    def test_gold_coat_in_hard_sun(self):
        """쨍한 햇빛에 찍힌 웰시코기. 그늘진 쪽만 따라가면 금빛 털이 밤색이 된다"""
        gold = np.c_[np.r_[np.full(300, 45), np.full(200, 70)], np.full(500, 11), np.full(500, 30)]
        white = np.repeat([(98, 0, 2)], 60, 0)
        photo = np.zeros(560, int)
        move = lp.sunlit(np.concatenate([gold, white]).astype(float), np.ones(560), photo)
        self.assertGreater(move[0], 5)
        self.assertEqual(move[1], 0)
        # 하얗게 날아간 곳이 없으면 햇빛이 아니라 털 색이 여럿인 것이다
        self.assertEqual(lp.sunlit(gold.astype(float), np.ones(500), photo[:500])[0], 0)

    def test_glossy_red_coat_is_deeper_than_the_photo(self):
        light = np.random.default_rng(2).normal(0, 10, 400)
        seen = np.array(RED) + np.c_[light, np.zeros((400, 2))]
        goal = np.repeat([RED], 50, 0).astype(float)
        deep = lp.deep_red(goal, seen, np.ones(400), 1.0)
        self.assertLess(deep[0, 0], RED[0] - 2)
        np.testing.assert_array_equal(lp.deep_red(goal, seen, np.ones(400), 0.0), goal)

    def test_golden_retriever_is_not_a_red_dog(self):
        light = np.random.default_rng(2).normal(0, 10, 400)
        seen = np.array((55, 16, 36)) + np.c_[light, np.zeros((400, 2))]
        goal = np.repeat([(55, 16, 36)], 50, 0).astype(float)
        np.testing.assert_array_equal(lp.deep_red(goal, seen, np.ones(400), 1.0), goal)

    def test_yellow_without_red_is_a_lamp(self):
        """어두운 방의 흰 말티즈는 턱이 노랗게 찍힌다. 금빛 털은 붉은 기운도 함께 있다"""
        now = lp.fur_only(np.array([(70, -1, 30), (62, 12, 38)], float))
        self.assertLess(now[0, 2], 14)
        self.assertEqual(now[1, 2], 38)

    def test_face_of_a_pitch_black_dog_can_be_seen(self):
        color = np.array([(3, 0, 0), (14, 1, 1), (40, 8, 14)], float)
        full, light, shine = lp.off_screen(lp.unlab(color)), np.ones((3, 3)), np.zeros(3)
        now = lp.lab(lp.on_screen(lp.show_black(full, light, shine)))[:, 0]
        self.assertGreater(now[0], 8)
        self.assertGreater(now[1], now[0] + 4)  # 어두운 털끼리의 차이는 남는다
        self.assertAlmostEqual(now[2], 40, delta=0.5)

    def test_guessed_patches_are_large(self):
        """앞모습 사진뿐인 바셋하운드의 몸에 흰 점이 흩어지지 않는다"""
        rng = np.random.default_rng(4)
        root = np.c_[np.zeros(N), rng.uniform(0, 0.4, N), rng.uniform(0, 0.2, N)]
        zone = np.zeros((N, len(lp.ZONES)))
        zone[:, lp.ZONES.index("옆구리")] = 1
        dots = np.linalg.norm((root[:, 1:] % 0.05) - 0.025, axis=1) < 0.012
        legs = root[:, 2] < 0.07
        color = np.where((dots | legs)[:, None], WHITE, (22, 6, 10)).astype(float)
        full = lp.unlab(color)
        now = lp.lab(lp.whole_patches(full, root, zone, 1.0))
        self.assertLess(np.median(now[dots & (root[:, 2] > 0.10), 0]), 40)
        self.assertGreater(np.median(now[root[:, 2] < 0.05, 0]), 75)
        np.testing.assert_array_equal(lp.whole_patches(full, root, zone, 0.0), full)

    def test_photo_with_hidden_hips_is_not_a_side_view(self):
        points = np.zeros((17, 2))
        points[[5, 6]], points[[11, 12]] = (20, 40), (80, 40)
        for score, side in ((0.5, ["front"]), (0.15, [])):
            dog = SimpleNamespace(
                points=points, mask=np.ones((100, 100), bool), scores=np.full(17, score)
            )
            self.assertEqual(lp.sides({"front": dog}), side)

    def test_neck_color_on_a_dark_hanging_ear(self):
        for dark, share, changed in ((BLACK, 0.6, True), (BLACK, 0.1, False), (WHITE, 0.6, False)):
            with self.subTest(dark=dark, share=share):
                own = np.arange(500) < 500 * share
                color = np.where(own[:, None], dark, (86, 2, 8)).astype(float)
                now = lp.lab(lp.dark_ear(lp.unlab(color), np.ones(500)))
                moved = np.abs(now - color).max(1)
                self.assertEqual(np.median(moved[~own]) > 20, changed)
                self.assertLess(moved[own].max(), 3)

    def test_white_neck_on_an_uneven_brown_ear(self):
        """귀의 갈색이 고르지 않아도 조금 낀 흰 털은 목이다. 흰 털이 많으면 무늬일 수 있어 둔다"""
        for few, changed in ((40, True), (200, False)):
            with self.subTest(few=few):
                color = np.repeat([(46.0, 8, 22)], 500, 0)
                color[:155, 0] = 20
                color[-few:] = (80, -1, 5)
                now = lp.lab(lp.dark_ear(lp.unlab(color), np.ones(500)))
                moved = np.abs(now - color).max(1)
                self.assertEqual(moved[-few:].min() > 20, changed)
                self.assertLess(moved[:-few].max(), 3)

    def test_fur_is_never_purple(self):
        hair = np.array([(16, 14, 6), (45, 40, 8), (45, 18, 34)], float)
        now = lp.not_red(hair)
        self.assertLess(now[0, 1], 6)
        self.assertLess(now[1, 1], 14)
        np.testing.assert_allclose(now[2], hair[2])

    def test_tan_marks_of_a_black_dog_are_not_grey(self):
        cells = np.r_[np.repeat([(14, 1, 1)], 300, 0), np.repeat([(52, 16, 30)], 120, 0)].astype(
            float
        )
        mixed = np.array([(40, 5, 5), (13, 1, 1)], float)
        now = lp.tan_marks(mixed, np.ones(2), cells, np.ones(420))
        self.assertGreater(now[0, 2], 12)
        self.assertEqual(now[0, 0], 40)
        np.testing.assert_allclose(now[1], mixed[1], atol=0.5)
        white = np.r_[cells, np.repeat([(88, 0, 3)], 80, 0)]  # 흰 털도 있으면 회색이 진짜일 수 있다
        np.testing.assert_array_equal(lp.tan_marks(mixed, np.ones(2), white, np.ones(500)), mixed)

    def test_edge_of_an_ear_is_not_trusted(self):
        """3D 귀가 사진 속 귀보다 조금만 커도 귀 테두리에 뒤의 목 색이 찍힌다"""
        at = np.stack(np.meshgrid(np.arange(60.0), np.arange(60.0)), -1).reshape(-1, 2)
        ear = np.abs(at - 30).max(1) < 24
        core = paint.ear_core(at, ear, 2.0)
        out = np.abs(at - 30).max(1)
        self.assertEqual(core[~ear].min(), 1)
        self.assertLess(core[ear & (out > 22)].max(), 0.35)
        self.assertGreater(core[out < 14].min(), 0.95)


if __name__ == "__main__":
    unittest.main()
