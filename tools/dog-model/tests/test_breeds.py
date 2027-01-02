"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

처음 만들어 보는 견종에서 나온 문제들. 사진과 AI 모델 없이, 가짜 자리와 색으로 확인한다."""

import copy
import unittest
from types import SimpleNamespace

import numpy as np
from PIL import Image
from test_same_place import BLACK, FAWN, WHITE, face, fixed, painted

from dog_look.models import dog_side
from dog_maker import like_photo as lp
from dog_maker.anydog import Any
from dog_maker.paint import speckled
from dog_maker.read_photos import width
from dog_maker.table import T

BROWN = (36, 12, 16)


def coat(*parts):
    """(색, 부위, 개수)마다 몸 위에 흩어진 털 → 색, 자리, 부위의 비중"""
    rng = np.random.default_rng(0)
    color = np.concatenate([np.repeat([c], n, 0) for c, _, n in parts]).astype(float)
    zone = np.concatenate([np.repeat([lp.ZONES.index(z)], n) for _, z, n in parts])
    root = rng.uniform([0.05, -0.2, 0.1], [0.05, 0.2, 0.3], (len(zone), 3))
    return lp.unlab(color), root.astype(np.float32), np.eye(len(lp.ZONES), dtype=np.float32)[zone]


class Reading(unittest.TestCase):
    def test_background_cut_out_instead_of_the_dog(self):
        """하얀 배경에 꽉 찬 검은 강아지. 관절이 다 오려낸 자리 밖에 있으면 안과 밖을 바꾼다"""
        dog = np.zeros((100, 120), bool)
        dog[20:80, 20:100] = True
        box, scores = (15, 15, 105, 85), np.full(10, 0.9)
        points = np.c_[np.linspace(30, 90, 10), np.linspace(30, 70, 10)]
        wrong = np.zeros_like(dog)
        wrong[15:85, 15:105] = ~dog[15:85, 15:105]
        np.testing.assert_array_equal(dog_side(wrong, box, points, scores), dog)
        np.testing.assert_array_equal(dog_side(dog, box, points, scores), dog)
        # 관절을 또렷하게 못 찾았으면 그대로 둔다
        np.testing.assert_array_equal(dog_side(wrong, box, points, scores * 0.3), wrong)

    def test_nose_right_beside_the_eyes(self):
        """그리펀처럼 납작한 얼굴이 작게 찍히면 눈과 코 사이가 몇 픽셀뿐이다. 멈추지 않고 코 폭을 모른다고 한다"""
        photo = Image.fromarray(np.random.default_rng(0).integers(0, 256, (60, 60, 3), np.uint8))
        for apart in (0.5, 1.0, 2.0, 4.0):
            for x in (30.0, 30.4, 59.9):
                width(photo, (x, 30.5), apart)


class Colors(unittest.TestCase):
    def test_brown_ear_on_a_white_neck_stays(self):
        """폭스테리어. 귀뿌리의 그늘은 색기가 없고, 갈색 귀는 털 색이다"""
        full = lp.unlab(np.repeat([BROWN, WHITE], 200, 0).astype(float))
        near = np.arange(400) < 200
        np.testing.assert_allclose(lp.lone_dark(full, near, ~near), full, atol=0.01)

    def test_black_dog_in_purple_light_is_not_brown(self):
        """뉴펀들랜드. 푸른 기운만 덜면 밤색이 된다"""
        full = lp.unlab(np.repeat([[24.0, 7, 7]], 300, 0))
        purple, warm = (np.repeat([[13.0, 8, b]], 50, 0) for b in (-8, 6))
        now = lambda photo, much: np.hypot(*lp.lab(lp.plain_black(full, photo, much))[0, 1:])
        self.assertLess(now(purple, 1.0), 3)
        self.assertGreater(now(warm, 1.0), 9)  # 정말 밤색으로 찍힌 강아지
        self.assertGreater(now(purple, 0.0), 9)  # 온몸이 검은 강아지가 아니다

    def test_grass_on_white_hair(self):
        """그레이트 피레니즈의 입가에 비친 풀빛은 덜고, 크림색과 금빛은 그대로 둔다"""
        kept = ([84.0, 3, 14], [66, 9, 26], [40, 1, 2], [70, 14, 40])
        olive, snow = [66.0, -3, 19], [WHITE] * 30
        now = lp.lab(lp.no_green(lp.unlab(np.array([olive, *kept, *snow], float))))
        self.assertGreaterEqual(now[0, 1], 0)
        self.assertLess(now[0, 2], 10)
        np.testing.assert_allclose(now[1:5], kept, atol=0.5)

    def test_cream_coat_with_a_green_cast_stays_cream(self):
        """코카스패니얼. 온몸이 푸르스름한 크림색으로 찍힌 것은 얼룩이 아니다. 하얗게 만들지 않고 붉은 기운만 채운다"""
        coat = np.repeat([[88.0, -1, 14], [90, 1, 12]], 50, 0)
        now = lp.lab(lp.no_green(lp.unlab(coat)))
        np.testing.assert_allclose(now[:, [0, 2]], coat[:, [0, 2]], atol=0.5)
        self.assertGreater(now[:, 1].min(), 0.8)


class BlackMuzzle(unittest.TestCase):
    def test_muzzle_seen_black_from_one_side(self):
        """말리노이즈. 한쪽에서만 검게 보였어도 주둥이는 두 쪽이 다 검다"""
        root, _ = face()
        eye = np.float32([0.03, -0.03, 0.03])
        muzzle = (root[:, 1] < -0.045) & (root[:, 2] < 0.015)
        half = muzzle & (root[:, 0] > 0.004)
        see = (root[:, 0] > 0).astype(float)
        now = {}
        for masked in (0.0, 1.0):
            out = fixed(
                painted(FAWN, FAWN, muzzle),
                painted(FAWN, BLACK, half),
                sure=see,
                eye=eye,
                masked=masked,
            )
            now[masked] = np.median(out[muzzle & (root[:, 0] < -0.02) & (root[:, 1] < -0.06), 0])
        self.assertLess(now[1.0], 35)
        self.assertLessEqual(now[1.0], now[0.0] + 1)

    def test_blotchy_muzzle_becomes_one_color(self):
        near, skull = np.r_[np.ones(600), np.zeros(300)], np.arange(900) >= 600
        now = lambda much, always, *colors: lp.lab(
            lp.black_muzzle(
                lp.unlab(np.repeat(colors, 300, 0).astype(float)), near, skull, much, always
            )
        )[300:600, 0].mean()
        self.assertLess(now(1.0, 0.0, BLACK, FAWN, FAWN), 40)
        self.assertGreater(now(0.0, 0.0, BLACK, FAWN, FAWN), 60)
        # 흰 털이 섞인 주둥이(복서)는 무늬고, 검은 데가 없으면 검게 하지 않는다
        self.assertGreater(now(1.0, 0.0, BLACK, WHITE, FAWN), 80)
        # 주둥이가 늘 검은 퍼그의 흰 털은 무늬가 아니라 번쩍인 빛이다
        self.assertLess(now(1.0, 1.0, BLACK, WHITE, FAWN), 45)
        self.assertGreater(now(1.0, 1.0, FAWN, FAWN, FAWN), 60)

    def test_grey_lips_split_into_black_and_white(self):
        """복서. 작게 찍힌 얼굴에서 회색으로 섞인 입술은 두 쪽을 함께 보고 검은 털과 흰 털로 가른다"""
        root, _ = face()
        half = np.abs(root) * [1, 0, 0] + root * [0, 1, 1]
        low = root[:, 2] < 0
        grey, pale = (52.0, 0, 2), (84.0, 0, 2)
        color = np.where(low[:, None], grey, pale)
        color[low & (root[:, 0] > 0), 0] += 6  # 한쪽만 조금 밝게 찍혔다
        near, skull = np.ones(len(root)), np.arange(len(root)) < 100
        out = lambda much: lp.lab(
            lp.black_muzzle(lp.unlab(color), near, skull, much, half=half.astype(np.float32))
        )[:, 0]
        now = out(1.0)
        for side in (root[:, 0] > 0, root[:, 0] < 0):
            self.assertLess(np.median(now[low & side]), 45)
        self.assertGreater(np.median(now[~low]), 78)
        np.testing.assert_allclose(out(0.0), color[:, 0], atol=0.5)


class WhiteChest(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(0)
        self.at = rng.uniform([-0.06, -0.2, 0.15], [0.06, -0.2, 0.27], (6000, 3)).astype(np.float32)
        x, y = np.meshgrid(np.arange(10.0), np.arange(12.0))
        self.spot = np.c_[x.ravel(), y.ravel()] * 10
        # 사진: 턱(y=-5) 밑 한 뼘부터 가운데만 희다
        self.bib = (np.abs(self.spot[:, 0] - 45) < 22) & (self.spot[:, 1] > 25)

    def put(self, body, photo):
        full = lp.unlab(np.repeat([body], len(self.at), 0).astype(float))
        normal = np.repeat([[0.0, -1, 0]], len(self.at), 0)
        view = self.spot, np.asarray(photo, float), (45.0, -5.0)
        out = lp.white_chest(full, self.at, normal, np.ones(len(self.at)), 0.275, [view])
        return lp.lab(out), lp.lab(full)

    def test_bib_goes_where_the_photo_has_it(self):
        """검은 강아지와 황갈색 복서의 흰 가슴은 사진에서 본 높이와 너비에 놓인다"""
        middle, height = np.abs(self.at[:, 0]) < 0.015, self.at[:, 2]
        for body in (BLACK, FAWN):
            now, _ = self.put(body, np.where(self.bib[:, None], WHITE, body))
            self.assertGreater(np.median(now[middle & (height < 0.22), 0]), 85)
            np.testing.assert_allclose(np.median(now[height > 0.262], 0), body, atol=3)
            np.testing.assert_allclose(np.median(now[self.at[:, 0] > 0.05], 0), body, atol=3)

    def test_nothing_changes_without_a_clear_bib(self):
        shade = np.c_[np.linspace(45, 60, len(self.spot)), np.zeros((len(self.spot), 2))]
        for body, photo in (
            (BLACK, np.repeat([BLACK], len(self.spot), 0)),  # 흰 데가 없다
            ((50, 0, 1), shade),  # 회색 털의 완만한 그늘
            (WHITE, np.where(self.bib[:, None], WHITE, BLACK)),  # 이미 희다
        ):
            now, before = self.put(body, photo)
            np.testing.assert_allclose(now, before, atol=0.5)


class LostPatches(unittest.TestCase):
    """흰 불독의 엉덩이에 있는 갈색 무늬. 사진과 3D의 칸을 같은 격자로 두고, 자리가 가까울수록 닮았다고 한다"""

    def put(self, body, photo, much=1.0, kept=1.0):
        """kept: 3D에 무늬가 남아 있는 자리(몸의 앞뒤로 이 값보다 뒤)"""
        y, z = np.meshgrid(np.linspace(-0.2, 0.2, 24), np.linspace(0.1, 0.3, 12))
        spots = np.c_[np.full(y.size, 0.05), y.ravel(), z.ravel()].astype(np.float32)
        rump = spots[:, 1] > 0.12  # 옆구리의 1/5
        color = np.where(rump[:, None], photo, WHITE).astype(float)
        like = 0.8 - np.linalg.norm(spots[:, None] - spots[None], axis=2)
        full, root, zone = coat((body, "옆구리", 6000))
        full[root[:, 1] > kept] = lp.unlab(np.array([photo], float))
        light, shine = np.ones((len(full), 1)), np.zeros(len(full))
        seen = np.eye(len(lp.ZONES))[np.full(len(spots), lp.ZONES.index("옆구리"))]
        out = lp.lost_patches(
            full, light, shine, root, zone, spots, like, color, seen, np.zeros(len(spots)), much
        )
        return lp.lab(lp.on_screen(out)), lp.lab(lp.on_screen(full)), root[:, 1]

    def test_patch_comes_back_where_the_photo_has_it(self):
        for photo in (BROWN, BLACK):
            now, before, y = self.put(WHITE, photo)
            np.testing.assert_allclose(np.median(now[y > 0.15], 0), photo, atol=9)
            np.testing.assert_allclose(now[y < 0.08], before[y < 0.08], atol=1)

    def test_half_lost_patch_comes_back_whole(self):
        """무늬가 사진의 2/3만 남았어도 끝까지 되살린다. 넓이가 거의 같으면 그대로 둔다"""
        now, before, y = self.put(WHITE, BLACK, kept=0.14)
        lost = (y > 0.125) & (y < 0.14)
        self.assertGreater(np.median(before[lost, 0]), 80)
        self.assertLess(np.median(now[lost, 0]), 45)
        now, before, _ = self.put(WHITE, BLACK, kept=0.12)
        np.testing.assert_allclose(now, before, atol=0.01)

    def test_nothing_changes_without_a_lost_patch(self):
        shade = (66, 0, 2)
        for body, photo, much in ((WHITE, WHITE, 1), (WHITE, shade, 1), (WHITE, BROWN, 0)):
            now, before, _ = self.put(body, photo, much)
            np.testing.assert_allclose(now, before, atol=0.01)


class Spots(unittest.TestCase):
    def test_dalmatian_has_spots_all_over(self):
        """온몸 사진에서 흐려진 회색 몸은 흰 바탕에 검은 점이 되고, 또렷하게 찍힌 얼굴은 그대로 둔다"""
        grey, white = (68, 0, 3), (88, 0, 2)
        full, root, zone = coat(
            (white, "주둥이", 3000), (grey, "귀", 2000), (white, "등", 6000), (grey, "옆구리", 9000)
        )
        now = lp.lab(lp.dalmatian(full, root, zone, 1.0))
        body = zone[:, lp.HEAD :].sum(1) > 0.5
        dark, pale = (now[body, 0] < 35).mean(), (now[body, 0] > 75).mean()
        self.assertTrue(0.08 < dark < 0.45, dark)
        self.assertGreater(dark + pale, 0.8)
        muzzle = zone[:, 1] > 0.5
        np.testing.assert_allclose(now[muzzle], lp.lab(full)[muzzle], atol=1)
        np.testing.assert_array_equal(lp.dalmatian(full, root, zone, 0.0), full)

    def test_flecks_only_on_pale_hair(self):
        """포인터의 흰 몸에는 귀 색 잔점이 있고, 갈색 머리에는 없다"""
        full, root, zone = coat((BROWN, "귀", 2000), (BROWN, "정수리", 2000), (WHITE, "등", 9000))
        now = lp.lab(lp.flecks(full, root, zone, 1.0))
        back = zone[:, lp.ZONES.index("등")] > 0.5
        self.assertTrue(0.05 < (now[back, 0] < 60).mean() < 0.5)
        np.testing.assert_allclose(now[~back], lp.lab(full)[~back], atol=1)
        np.testing.assert_array_equal(lp.flecks(full, root, zone, 0.0), full)

    def dog(self, breeds, white, weight_kg=None, spots=0, patches=(), dark=(12, 0, 0), size=7):
        """흰 타원 몸에 점(spots개)이나 큰 무늬를 그린 사진 한 장을 읽은 강아지"""
        y, x = np.mgrid[:300, :400]
        body = np.hypot((x - 200) / 180, (y - 150) / 110) < 1
        color = np.zeros((300, 400, 3)) + white
        rng = np.random.default_rng(1)
        dots = [(*rng.uniform((60, 70), (340, 230)), size) for _ in range(spots)]
        for at_x, at_y, wide in (*dots, *patches):
            color[np.hypot(x - at_x, y - at_y) < wide] = dark
        light = lp.unlab(color) ** (1 / 2.2) * 255
        light[~body] = (90, 130, 60)
        image = Image.fromarray(np.uint8(light))
        found = {"left": SimpleNamespace(image=image, mask=body)}
        return SimpleNamespace(read={"breeds": breeds}, found=found, weight_kg=weight_kg)

    def test_spots_need_to_be_in_the_photo(self):
        """달마시안으로 읽혀도 사진에 점이 없으면 찍지 않는다. 그때는 진짜 무늬를 살리는 단계가 돈다"""
        sure = [("dalmatian", 29.0), ("great dane", 21.0)]
        big = ((120, 130, 45), (260, 110, 50))
        self.assertEqual(speckled(self.dog(sure, WHITE, spots=60)), (True, False, True))
        self.assertEqual(
            speckled(self.dog(sure, (45, 3, 6), spots=60, dark=(8, 0, 0))), (True, False, True)
        )
        for plain in (
            self.dog(sure, WHITE),
            self.dog(sure, BROWN),
            self.dog(sure, BLACK),
            self.dog(sure, WHITE, patches=big),  # 바둑이
            self.dog(sure, (55, 12, 30), spots=60),  # 황갈색 털의 점
        ):
            self.assertEqual(speckled(plain), (False, False, False))

    def test_unsure_breeds_need_more_spots(self):
        """그레이트데인과 점수가 비슷하거나 몸무게가 4kg이면, 점 몇 개로는 달마시안으로 보지 않는다"""
        close = [("dalmatian", 28.0), ("great dane", 27.7)]
        sure = [("dalmatian", 28.0), ("chihuahua", 25.0)]
        few, many = dict(spots=60, size=5), dict(spots=160, size=4)
        self.assertTrue(speckled(self.dog(sure, WHITE, 25, **few))[0])
        self.assertFalse(speckled(self.dog(close, WHITE, None, **few))[0])
        self.assertFalse(speckled(self.dog(sure, WHITE, 4, **few))[0])
        self.assertTrue(speckled(self.dog(close, WHITE, None, **many))[0])
        self.assertTrue(speckled(self.dog(sure, WHITE, 4, **many))[0])

    def test_flecks_need_to_be_in_the_photo(self):
        """포인터로 읽힌 갈색 얼룩 강아지의 깨끗한 흰 털에는 잔점을 찍지 않는다"""
        pointer = [("german shorthaired pointer", 30.0), ("weimaraner", 22.0)]
        patch = dict(patches=((120, 130, 45),), dark=BROWN)
        self.assertEqual(speckled(self.dog(pointer, WHITE, **patch)), (False, False, False))
        self.assertEqual(
            speckled(self.dog(pointer, WHITE, spots=150, size=2.5)), (False, True, True)
        )
        merle = [("australian shepherd", 29.0), ("border collie", 22.0)]
        self.assertEqual(speckled(self.dog(merle, WHITE)), (False, False, True))


class Shapes(unittest.TestCase):
    def test_bulldog_lips_hang_like_round_bags(self):
        """불독과 복서의 입술은 둥근 주머니처럼 처지고, 입술이 얇은 퍼그와 보스턴테리어는 그대로다"""
        heavy = ("English bulldog", "french bulldog", "boxer")
        for name in (*heavy, "pug", "boston terrier", "great dane"):
            with self.subTest(name):
                dog = Any().load(copy.deepcopy(T[name]))
                self.assertEqual(dog.saggy() > 0.5, name in heavy)
                # 가운데(t=0.68)가 가장 길고 끝은 도로 짧아진다
                wide = 0.95 * dog.muzzle()[0]
                at = np.array([[0.0015 + t * wide, dog.P["ny"], 0.3] for t in (0.68, 1.0)])
                middle, end = dog.flews(at.astype(np.float32))
                self.assertEqual(bool(middle > end), name in heavy)


if __name__ == "__main__":
    unittest.main()
