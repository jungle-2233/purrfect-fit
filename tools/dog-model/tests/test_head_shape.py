"""둥글게 깎은 강아지의 머리를 사진 속 윤곽대로 만드는지, 처진 귀가 머리털과 따로 보이는지."""

import copy
import unittest
from types import SimpleNamespace as Some

import numpy as np

from dog_maker import head_shape, known_dogs, like_photo
from dog_maker.anydog import Any
from dog_maker.cam import Ro
from dog_maker.head_shape import ROUND, TALL, TURN, WIDE
from dog_maker.shape import PARTS
from dog_maker.table import T


def seen(side, top, ears=0.0):
    """사진에서 잰 머리. side, top: 옆과 위의 반지름(m), ears: 귀가 머리 옆으로 더 나온 만큼(m)"""
    a = np.radians(TURN)
    head = 1 / np.hypot(np.sin(a) / side, np.cos(a) / top)
    hang = (TURN >= 90) & (TURN <= 140)
    return dict(
        full=head + ears * hang,
        head=head - 0.012 * hang * (ears > 0),
        apart=float(ears > 0),
        at=(side, -0.03) if ears else None,
        back=0.0,
        ear=np.full(len(ROUND), 0.03) if ears else None,
        sure=1.0,
    )


class Outline(unittest.TestCase):
    def test_reach_follows_the_shape_on_the_photo(self):
        x, z = np.meshgrid(WIDE, TALL, indexing="ij")
        for side, top in ((0.07, 0.07), (0.09, 0.06)):
            on = (np.hypot(x / side, z / top) < 1).astype(np.float32)
            far = head_shape.reach(on, (0.0, 0.0), TURN)
            self.assertAlmostEqual(far[0], top, delta=0.005)
            self.assertAlmostEqual(far[9], side, delta=0.005)

    def test_star_is_zero_on_the_outline_and_negative_inside(self):
        reach = np.linspace(0.05, 0.10, len(TURN))
        a = np.radians(TURN)
        edge = np.c_[reach * np.sin(a), 0 * a, reach * np.cos(a)]
        far = lambda p: head_shape.star(p, (0, 0, 0), TURN, reach, 0.06)
        np.testing.assert_allclose(far(edge), 0, atol=1e-5)
        self.assertTrue((far(edge * 0.8) < 0).all() and (far(edge * 1.2) > 0).all())
        self.assertTrue(np.isfinite(far(np.zeros((1, 3)))).all())

    def test_ears_leave_the_head_further_down(self):
        """귀는 머리 위에서 흘러나와 밑으로 갈수록 떨어진다"""
        look = seen(0.07, 0.07, ears=0.02)
        shape = head_shape.cut(look, 1.0, 1.0)
        gap = look["full"] - np.array(shape["head"])
        self.assertGreater(gap[TURN == 130][0], gap[TURN == 90][0])
        self.assertEqual(shape["apart"], 1.0)

    def test_a_show_cut_hides_the_ears_in_one_ball(self):
        look = seen(0.07, 0.07, ears=0.02)
        ball, loose = (head_shape.cut(look, v, 1.0) for v in (5.0, 1.0))
        self.assertLess(ball["apart"], 0.3)
        self.assertEqual((ball["comb"], loose["comb"]), (0.0, 1.0))

    def test_the_chest_below_the_chin_is_not_the_head(self):
        """정면에서는 턱 밑으로 가슴털이 이어져 보여 머리가 가슴까지 내려왔다"""
        low = lambda *chin: head_shape.cut(seen(0.08, 0.12), 1.0, 1.0, *chin)["head"][-1]
        self.assertLess(low(), 0.08)
        self.assertLess(low(0.060), low(0.075))
        self.assertLess(low(0.075), 0.085)
        side = head_shape.cut(seen(0.08, 0.12), 1.0, 1.0)["head"][9]
        self.assertAlmostEqual(side, 0.08, delta=0.008)  # 옆은 그대로

    def test_the_chin_is_measured_on_the_side_photo(self):
        across = np.array([[0, 1, 0], [0, 0, -1], [-1, 0, 0]], float)  # 왼쪽에서 본 카메라
        middle = head_shape.MIDDLE
        cam = [*Ro.from_matrix(across).as_rotvec(), *(-across @ (middle + [1.0, 0, 0]))]
        c = dict(cam=cam, f=1000, w=600, h=600, sz=60, sil=0.02)
        x, y = np.meshgrid(np.arange(600) - 300, np.arange(600) - 300)
        y_, z_ = x / 1000, -y / 1000  # 머리 가운데에서 잰 자리(m). 얼굴은 왼쪽을 본다
        head = np.hypot((y_ + 0.03) / 0.09, z_ / 0.07) < 1
        for body, want in ((y_ > 0.03, 0.07), (y_ > -0.2, None)):
            dog = head | (body & (z_ < 0))
            found = head_shape.chin(Some(found={"left": Some(mask=dog)}), {"left": c})
            if want is None:
                self.assertIsNone(found)
            else:
                self.assertAlmostEqual(found, want, delta=0.006)
        front = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
        c["cam"] = [*Ro.from_matrix(front).as_rotvec(), *(-front @ (middle - [0, 1.0, 0]))]
        self.assertIsNone(head_shape.chin(Some(found={"left": Some(mask=head)}), {"left": c}))


class Heads(unittest.TestCase):
    def head(self, look):
        """그 윤곽으로 깎은 강아지의 머리와 귀가 옆으로 어디까지 나오는지(m)"""
        dog = copy.deepcopy(T["bichon frise"])
        shape = head_shape.cut(look, 1.0, 1.0)
        dog["coat"] |= dict(shape=shape, ball=shape["ball"], round=2)
        dog = Any().load(dog)
        x = np.linspace(0.02, 0.18, 161, dtype=np.float32)
        line = np.c_[x, np.full_like(x, -0.180), np.full_like(x, 0.325)]
        head, ear = (
            float(x[far(line) < 0].max(initial=0))
            for far in (dog.dome, lambda p: dog.ear_puff(p, placed=True) if dog.HANG else p[:, 0])
        )
        return head, ear

    def test_round_dogs_with_different_outlines_get_different_heads(self):
        """예전에는 둥근 강아지가 모두 같은 공이었다"""
        big, small = (self.head(seen(w, 0.075))[0] for w in (0.085, 0.065))
        self.assertAlmostEqual(big - small, 0.020, delta=0.004)

    def test_ears_stand_out_from_the_head(self):
        head, ear = self.head(seen(0.065, 0.075, ears=0.03))
        self.assertGreater(ear, head + 0.015)
        self.assertEqual(self.head(seen(0.065, 0.075))[1], 0.0)


class Parts(unittest.TestCase):
    def test_a_known_cell_is_read_as_its_own_part(self):
        cells, parts = known_dogs._heads()
        some = np.random.default_rng(0).permutation(len(cells))[:200]
        read = known_dogs.parts_of(cells[some])
        np.testing.assert_allclose(read.sum(1), parts[some].sum(1), atol=0.1)
        self.assertGreater((read.argmax(1) == parts[some].argmax(1)).mean(), 0.9)
        self.assertEqual(read.shape[1], len(PARTS))


class Ears(unittest.TestCase):
    def setUp(self):
        self.n = 1000
        self.ear = np.r_[np.ones(self.n), np.zeros(self.n)]
        self.skull = self.ear < 0.5
        self.lit = np.full((2 * self.n, 3), 0.8)

    def paint(self, head, times, sure=1.0, bright=65.0):
        full = np.tile(np.array(head, float), (2 * self.n, 1))
        out = like_photo.ear_color(
            full, self.lit, self.ear, self.skull, (np.array(times), bright, sure)
        )
        np.testing.assert_allclose(out[self.skull], full[self.skull])
        return like_photo.lab(out[0]) - like_photo.lab(full[0])

    def test_dark_ears_of_a_golden_dog_stay_dark(self):
        move = self.paint((0.45, 0.27, 0.12), (0.45, 0.33, 0.25))
        self.assertLess(move[0], -8)

    def test_apricot_ears_of_a_white_dog_stay_apricot(self):
        move = self.paint((0.8, 0.78, 0.74), (0.75, 0.55, 0.40))
        self.assertGreater(move[1], 3)
        self.assertGreater(move[2], 5)

    def test_light_falling_on_one_side_is_not_a_color(self):
        for times in ((0.9, 0.9, 0.9), (1.1, 1.1, 1.1)):
            self.assertLess(np.abs(self.paint((0.5, 0.4, 0.3), times)).max(), 0.5)

    def test_only_the_wrong_part_of_an_ear_is_moved(self):
        """귀 끝만 희게 칠해진 시추: 뿌리 쪽은 이미 사진의 갈색이라, 끝과 함께 옮기면 주황빛이 된다"""
        face, brown = np.array([0.8, 0.78, 0.74]), np.array([0.35, 0.22, 0.12])
        full = np.tile(face, (2 * self.n, 1))
        root = np.arange(2 * self.n) < self.n * 0.4
        full[root] = brown
        lit = np.ones_like(self.lit)
        shown = [np.median(like_photo.on_screen(np.tile(c, (9, 1))), 0) for c in (face, brown)]
        out = like_photo.ear_color(
            full, lit, self.ear, self.skull, (shown[1] / shown[0], 65.0, 1.0)
        )
        move = like_photo.lab(out) - like_photo.lab(full)
        self.assertLess(np.abs(move[root]).max(), 1)
        self.assertLess(move[self.n - 1, 0], -12)

    def test_black_dogs_and_unseen_ears_are_left_alone(self):
        self.assertLess(np.abs(self.paint((0.02, 0.02, 0.02), (0.4,) * 3, bright=15.0)).max(), 0.5)
        full = np.full((2 * self.n, 3), 0.5)
        self.assertIs(like_photo.ear_color(full, self.lit, self.ear, self.skull, None), full)

    def test_the_head_is_shaded_beside_the_ear_but_not_above_it(self):
        z = np.linspace(-0.06, 0.06, 300)
        flap = np.c_[np.full(300, 0.05), np.zeros(300), z]
        beside = flap + [0, -0.004, 0]
        away = flap + [0, -0.030, 0]
        at = np.r_[flap, beside, away].astype(np.float32)
        ear = np.arange(900) < 300
        shade = like_photo.ear_shade(at, ear, ~ear)
        self.assertEqual(shade[:300].max(), 0)
        self.assertGreater(shade[300:450].min(), 0.5)
        self.assertLess(shade[600 - 20 : 600].max(), 0.2)
        self.assertEqual(shade[600:].max(), 0)


class Skin(unittest.TestCase):
    def test_pink_skin_does_not_stain_a_white_face(self):
        full = like_photo.unlab(np.tile([94.0, 0.5, 4.0], (600, 1)))
        full[:40] = like_photo.unlab(np.array([82.0, 10.0, 9.0]))  # 입꼬리의 분홍
        full[40:80] = like_photo.unlab(np.array([70.0, 7.0, 22.0]))  # 눈물 자국
        out = like_photo.lab(like_photo.no_skin(full, np.ones(600, bool)))
        self.assertLess(out[:40, 1].max(), 3)
        self.assertGreater(out[40:80, 2].min(), 20)

    def test_a_cream_dog_keeps_its_color(self):
        full = like_photo.unlab(np.tile([78.0, 8.0, 12.0], (600, 1)))
        out = like_photo.no_skin(full, np.ones(600, bool))
        np.testing.assert_allclose(out, full, atol=0.01)


if __name__ == "__main__":
    unittest.main()
