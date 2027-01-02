"""푸들, 비숑, 퍼그, 차우차우, 골든 리트리버처럼 그 견종에만 있는 모양과 색. AI는 부르지 않는다."""

import copy
import unittest
from types import SimpleNamespace as Some

import numpy as np

from dog_maker import like_photo as lp
from dog_maker import refine, shape
from dog_maker.anydog import Any
from dog_maker.table import T


def furs(*groups, each=300):
    """(부위, 앞뒤 자리, 높이, Lab 색)들 → 털 색, 털뿌리의 자리, 부위 무게"""
    zone = np.repeat(np.eye(len(lp.ZONES))[[lp.ZONES.index(g[0]) for g in groups]], each, 0)
    root = np.repeat([[0.02, *g[1:3]] for g in groups], each, 0).astype(np.float32)
    return lp.unlab(np.repeat([g[3] for g in groups], each, 0).astype(float)), root, zone


def after(full, each=300):
    return lp.lab(full).reshape(-1, each, 3).mean(1)


def look(name, **values):
    return copy.deepcopy(T[name]) | values


class Color(unittest.TestCase):
    def test_bright_gold_does_not_turn_green(self):
        """화면보다 밝은 금빛은 붉은 빛만 잘려 풀빛이 됐다"""
        gold = np.array([[88.0, 20, 62], [60, 12, 30]])
        now = lp.lab(lp.same_hue(gold))
        hue = lambda c: np.degrees(np.arctan2(c[:, 2], c[:, 1]))
        np.testing.assert_allclose(hue(now), hue(gold), atol=6)
        np.testing.assert_allclose(now[1], gold[1], atol=0.1)  # 낼 수 있는 색은 그대로
        self.assertLessEqual(lp.same_hue(gold).max(), 1)

    def test_a_dark_nape_is_a_mark_only_if_the_face_has_it_too(self):
        cream, dark = (70, 6, 20), (35, 4, 10)
        for brow, kept in ((cream, False), (dark, True)):
            with self.subTest(kept=kept):
                full, root, zone = furs(
                    ("정수리", -0.20, 0.34, cream),
                    ("정수리", -0.20, 0.34, cream),
                    ("정수리", -0.20, 0.34, brow),
                    ("볼", -0.20, 0.30, brow),
                    ("정수리", -0.14, 0.34, dark),
                    ("목·가슴", -0.05, 0.25, cream),
                    ("목·가슴", -0.05, 0.25, cream),
                )
                nape = after(lp.lone_nape(full, root, zone, 1.0))[4, 0]
                self.assertEqual(nape < 45, kept)
                np.testing.assert_allclose(lp.lone_nape(full, root, zone, 0.0), full)

    def test_an_open_mouths_black_is_not_a_beard(self):
        cream, black = (72, 5, 18), (28, 3, 6)
        for cheek, kept in ((cream, False), (black, True)):
            with self.subTest(kept=kept):
                full, _, zone = furs(
                    ("정수리", 0, 0, cream), ("볼", 0, 0, cheek), *[("목·가슴", 0, 0, cream)] * 24,
                    ("목·가슴", 0, 0, black),
                )  # fmt: skip
                self.assertEqual(after(lp.lone_throat(full, zone, 1.0))[-1, 0] < 40, kept)
                np.testing.assert_allclose(lp.lone_throat(full, zone, 0.0), full)

    def test_a_poodles_face_is_one_color(self):
        full, _, zone = furs(
            ("정수리", 0, 0, (50, 15, 25)),
            ("볼", 0, 0, (70, 15, 25)),
            ("주둥이", 0, 0, (30, 15, 25)),
        )
        now = after(lp.plain_face(full, zone, 1.0))[:, 0]
        self.assertLess(now.max() - now.min(), 25)
        np.testing.assert_allclose(lp.plain_face(full, zone, 0.0), full)

    def test_the_mouth_leaves_no_black_mark_on_a_chows_lips(self):
        full, _, zone = furs(*[("주둥이", 0, 0, (65, 8, 25))] * 3, ("주둥이", 0, 0, (20, 1, 1)))
        lips = np.zeros(len(full))
        self.assertGreater(after(lp.lip_blot(full, zone, lips, 1.0))[3, 0], 60)
        self.assertLess(after(lp.lip_blot(full, zone, lips + 1, 1.0))[3, 0], 25)  # 입술은 검다

    def test_a_yellow_labrador_is_cream_not_grey(self):
        full, _, zone = furs(("정수리", 0, 0, (78, 0, 4)), ("볼", 0, 0, (72, 0, 4)))
        now = after(lp.cream(full, zone, np.zeros(len(full)), 1.0))
        self.assertGreater(now[:, 2].min(), 9)
        black, _, zone = furs(("정수리", 0, 0, (14, 0, 0)), ("볼", 0, 0, (12, 0, 0)))
        np.testing.assert_allclose(lp.cream(black, zone, np.zeros(len(black)), 1.0), black)


class Spitz(unittest.TestCase):
    def test_its_eyes_are_level(self):
        plain, level = look("samoyed"), look("samoyed")
        level["face"] = level["face"] | dict(level=1.0) if "face" in level else dict(level=1.0)
        self.assertLess(Any().load(plain).SLANT, 0)
        self.assertGreater(Any().load(level).SLANT, 0.05)


class Retriever(unittest.TestCase):
    def test_its_brow_slopes_back_over_a_slimmer_muzzle(self):
        """이마는 눈 위로 올라오되 벽처럼 서지 않고, 정수리는 혹이 아니라 넓다"""
        for name, slim in refine.RETRIEVER.items():
            V = look(name)
            V["face"] |= dict(mw=1.4, md=1.3, sh=0.9, fz=-0.002, fy=0.0, st=0.001)
            refine.brow_over_muzzle(V, slim)
            F = V["face"]
            self.assertLessEqual((F["mw"], F["md"]), slim)
            self.assertTrue(0.033 < F["fz"] + 0.3735 - F["ez"] < 0.037)
            self.assertLess(F["fy"], 0)  # 뒤로 누운 이마
            self.assertGreaterEqual(F["fw"], 1.1)
            again = dict(F)
            refine.brow_over_muzzle(V, slim)
            self.assertEqual(again, V["face"])


class Shiba(unittest.TestCase):
    def test_its_neck_is_thick_with_flesh_and_hair(self):
        V = look("shiba inu")
        before = np.mean(V["coat"]["L"][1])
        refine.thick_neck(V)
        for k, usual in (("neck", refine.NECK), ("throat", refine.THROAT)):
            self.assertTrue(all(np.array(V["body"][k]) > 1.2 * np.array(usual)))
        self.assertAlmostEqual(np.mean(V["coat"]["L"][1]), 1.5 * before)


class ShihTzu(unittest.TestCase):
    def test_wide_ears_are_taken_as_full_cheeks(self):
        V = look("shih tzu", flare=[0.02, 0.02, 0.02, 0.0], fall=None)
        V["face"].update(cw=1.0, eb=0.04)
        V["ruff"] = dict(prof=[0.01] * 5, side=0.01)
        refine.hide_ears(V)
        self.assertLessEqual(max(V["flare"]), 0.008)
        self.assertGreater(V["face"]["cw"], 1.1)
        self.assertGreater(V["face"]["eb"], 0.045)
        self.assertEqual(V["ruff"], dict(prof=refine.CHEEKS, side=refine.CHEEKS[2]))

    def head(self, ear_lab):
        """정수리의 털 1,000올과 그 옆으로 늘어진 귀의 털 3,000올"""
        r = np.random.default_rng(1)
        skull = r.uniform([0, -0.2, 0.37], [0.03, -0.1, 0.40], (1000, 3))
        ears = r.uniform([0.04, -0.14, 0.28], [0.05, -0.10, 0.36], (3000, 3))
        color = np.repeat(np.array([[75.0, 3, 14], ear_lab]), (1000, 3000), 0)
        is_ear = np.arange(4000) >= 1000
        return lp.unlab(color), np.concatenate([skull, ears]), is_ear

    def test_its_ears_run_on_from_the_hair_of_the_head(self):
        full, root, ear = self.head([45.0, 8, 20])
        now = lp.lab(lp.ear_locks(full, root, ear.astype(float), ~ear, 0.36, 0.08))
        at = lambda lo, hi: np.median(now[ear & (root[:, 2] > lo) & (root[:, 2] < hi), 0])
        self.assertGreater(at(0.35, 0.36), 54)  # 뿌리 쪽은 머리털의 밝기로
        self.assertLess(abs(at(0.28, 0.29) - 45), 3)  # 끝은 귀의 색 그대로
        self.assertGreater(now[ear, 0].std(), 3)  # 밝은 가닥과 짙은 가닥
        np.testing.assert_allclose(now[~ear], lp.lab(full)[~ear], atol=1e-3)

    def test_purple_ears_become_as_yellow_as_the_photo(self):
        full, root, ear = self.head([45.0, 14, 2])
        lit = np.ones(len(full))[:, None]
        face, brown = (lp.unlab(np.array([c], float))[0] for c in ([75, 3, 14], [47, 9, 26]))
        now = lp.lab(lp.ear_color(full, lit, ear.astype(float), ~ear, (brown / face, 75.0, 1.0)))
        self.assertGreater(np.median(now[ear, 2]), 10)
        np.testing.assert_allclose(now[~ear], lp.lab(full)[~ear], atol=1e-3)


class Chow(unittest.TestCase):
    def made(self, *breeds):
        values = look("chow chow")
        values["face"] = dict(er=0.0120, eo_=0.90, mw=1.0, md=1.0, ns=0.7)
        refine.chubby(Some(read=dict(breeds=breeds)), values)
        return values

    def test_only_a_chow_gets_folds_of_flesh(self):
        plain = self.made(("samoyed", 20.0), ("chow chow", 10.0))
        self.assertNotIn("fat", plain["face"])
        self.assertEqual(plain["coat"], T["chow chow"]["coat"])
        face = self.made(("chow chow", 20.0), ("samoyed", 10.0))["face"]
        self.assertGreater(face["fat"], 0.95)
        self.assertLess(face["er"], 0.0110)
        self.assertLess(face["eo_"], 0.65)
        self.assertGreater(face["mw"], 1.9)

    def test_flesh_pushes_the_brow_and_cheeks_out(self):
        points = np.random.default_rng(0).uniform((0, -0.24, 0.28), (0.07, -0.15, 0.36), (4000, 3))
        out = {}
        for fat in (0.0, 1.0):
            dog = Any().load(look("chow chow") | {"face": {"fat": fat}})
            shape.use(dog)
            out[fat] = dog.bones(points.astype(np.float32))[0]
        self.assertGreater(((out[1.0] < 0) & (out[0.0] > 0)).sum(), 30)


class Pug(unittest.TestCase):
    def test_the_wide_side_of_a_button_ear_lies_on_the_head(self):
        """넓은 면이 뒤를 보면 귀가 옆에서 아가미처럼 보인다"""
        dog = Any().load(look("pug"))
        face = np.array(dog.EAR_FACE) / np.linalg.norm(dog.EAR_FACE)
        self.assertGreater(abs(face[0]), 0.6)
        self.assertLess(abs(face[1]), 0.5)


if __name__ == "__main__":
    unittest.main()
