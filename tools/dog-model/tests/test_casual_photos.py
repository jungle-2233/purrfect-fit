"""보호자가 편하게 찍은 사진(누워 있음, 위에서 찍음, 고개를 돌림, 멀리 있음)이 섞여도 결과가 흔들리지 않는지."""

import unittest
from unittest import mock

import numpy as np
from dog_maker import fit_face, like_photo, paint, ratio, read_photos
from PIL import Image


def photo(eyes=2, nose=0.8, **more):
    points = dict(eyes=[(0, 0, 0.8)] * eyes, nose=(0, 5, nose) if nose else None)
    return dict(pt=points, **more)


class Trust(unittest.TestCase):
    def test_photo_without_a_face_is_trusted_less(self):
        """뒷모습과 고개를 돌린 사진은 견종을 절반쯤만 맞힌다"""
        clear = {"dachshund": 18.0, "pug": 5.0}
        self.assertEqual(read_photos._trust(photo(), clear), 1)
        for turned in (photo(eyes=0), photo(nose=None), photo(nose=0.56)):
            self.assertEqual(read_photos._trust(turned, clear), 0.5)

    def test_photo_that_looks_like_no_breed_is_trusted_least(self):
        """검은 닥스훈트를 위에서 찍은 뒷모습은 어떤 견종과도 안 닮아서, 견종을 엉뚱하게 고른다"""
        blurry = {"English bulldog": 10.1, "black and tan coonhound": 10.0}
        self.assertLess(read_photos._trust(photo(eyes=0, nose=None), blurry), 0.1)

    def test_coat_follows_the_photo_that_shows_the_dog(self):
        """잘 찍은 사진 한 장은 짧은 털, 못 나온 사진 석 장은 긴 털로 읽혔을 때"""
        kinds = lambda smooth, wavy: [-4.2] * 9 + [1, 0, 0, 0, 0] + [smooth, 0, 0, wavy, 0, 0]
        good = dict(attr=kinds(0.9, 0.0), trust=1.0)
        bad = dict(attr=kinds(0.0, 0.9), trust=0.05)
        read = dict(
            breeds=[("dachshund", 20.0), ("long haired dachshund", 20.0)],
            ask=dict(ear=dict(drop=10.0, prick=8.0)),
            photos=dict(front=good, left=bad, right=bad, back=bad),
        )
        with mock.patch.object(fit_face, "_tail_seen", return_value=(None, 0)):
            coat = lambda: fit_face.prior(read_photos.Job({}, {}, read, {}), None)["coat"]["type"]
            self.assertEqual(coat(), "smooth")
            for one in read["photos"].values():
                one["trust"] = 1.0
            self.assertEqual(coat(), "wavy")

    def test_legs_are_measured_only_where_the_dog_stands(self):
        """누운 사진과 위에서 찍은 사진의 다리 길이는 0에 가깝다"""
        lying = dict(standing=False, ratio=dict(legs=0.01))
        above = dict(standing=False, ratio=dict(legs=-0.09))
        side = dict(standing=True, ratio=dict(legs=0.18, head=0.2))
        front = dict(standing=True, ratio={})
        self.assertEqual(ratio.measured([lying, side, above, front]), dict(legs=0.18, head=0.2))
        self.assertEqual(ratio.measured([lying, front, above]), dict(legs=-0.04))


class Colors(unittest.TestCase):
    def test_dark_coat_does_not_follow_one_sunny_photo(self):
        """초콜릿색 닥스훈트를 햇빛 아래에서 찍은 사진이 한 장 섞이면 온몸이 회갈색이 된다"""
        sunny, usual = np.array([55, 12, 24.0]), np.array([28, 10, 18.0])
        which = np.repeat([0, 1], 300)
        color = np.where(which[:, None] == 0, sunny, usual)
        even = np.repeat([[36, 11, 20.0]], 600, 0)
        move = lambda *more: like_photo.best_light(color, even, np.ones(600), which, 0.0, *more)
        self.assertGreater(move()[0], 6)
        self.assertLess(move(30.0, 1.0)[0], 0.5)  # 초콜릿색의 보통 밝기
        np.testing.assert_allclose(move(62.0, 1.0), move())  # 크림색이라고 읽혔으면 그대로 밝힌다
        np.testing.assert_allclose(move(30.0, 1.0)[1:], move()[1:])  # 빛깔은 그대로 옮긴다
        np.testing.assert_allclose(move(30.0, 0.0), move())  # 여러 색이면 이름의 밝기를 안 믿는다

    def black_dog(self, shine):
        """검은 털에 황갈색 점, 뒤집힌 귀의 분홍 속살, 번쩍인 자리(shine만큼)가 있는 사진"""
        color = np.full((100, 100, 3), (22, 20, 21), np.uint8)
        color[:10] = 150, 95, 60
        color[10:12] = 205, 165, 155
        color[-shine:] = 190, 192, 195
        return Image.fromarray(color), np.ones((100, 100), bool)

    def test_glare_on_black_coat_is_not_white_fur(self):
        image, mask = self.black_dog(shine=12)
        fixed = np.asarray(paint.matte(image, mask, 1.0), int)
        self.assertLess(fixed[-1, 0].max(), 70)
        self.assertLess(fixed[11, 0].max(), 80)
        np.testing.assert_allclose(fixed[50, 0], (22, 20, 21), atol=1)
        self.assertGreater(fixed[0, 0, 0] - fixed[0, 0, 2], 60)  # 황갈색 점은 그대로 황갈색이다

    def test_usual_gloss_and_other_dogs_are_left_alone(self):
        image, mask = self.black_dog(shine=1)
        fixed = np.asarray(paint.matte(image, mask, 1.0), int)
        np.testing.assert_allclose(fixed[-1], np.asarray(image)[-1], atol=1)
        np.testing.assert_allclose(fixed[0], np.asarray(image)[0], atol=1)
        self.assertIs(paint.matte(image, mask, 0.0), image)

    def test_small_sheen_goes_when_the_dog_has_no_white(self):
        """흰 털이 없는 것이 뚜렷하면 가슴에 조금 비친 햇빛도 흰 무늬가 아니다"""
        image, mask = self.black_dog(shine=1)
        fixed = np.asarray(paint.matte(image, mask, 1.0, sure=1.0), int)
        self.assertLess(fixed[-1].max(), 80)
        np.testing.assert_allclose(fixed[0], np.asarray(image)[0], atol=1)
        np.testing.assert_allclose(fixed[50], np.asarray(image)[50], atol=1)

    def test_tan_muzzle_under_the_blue_sky_is_not_bare_skin(self):
        """하늘빛에 찍힌 붉은 황갈색 주둥이는 분홍 속살과 색기가 같지만 더 어둡다"""
        image, mask = self.black_dog(shine=1)
        color = np.array(image)
        color[20:30] = 96, 68, 66
        fixed = np.asarray(paint.matte(Image.fromarray(color), mask, 1.0, sure=1.0), int)
        np.testing.assert_allclose(fixed[25], color[25], atol=1)
        self.assertLess(fixed[11, 0].max(), 80)

    def test_one_photo_in_the_dark_does_not_turn_a_white_dog_grey(self):
        """몸이 그늘에 묻힌 사진 한 장까지 섞어 밝기를 맞추면 흰 그레이트데인이 회색이 된다"""
        legs = np.zeros((400, len(like_photo.ZONES)))
        legs[:, like_photo.ZONES.index("다리")] = 1
        photo = np.repeat(["back", "front", "left", "right"], 100)
        light = np.repeat([12, 80, 84, 86], 100)
        color = like_photo.unlab(np.c_[light, light * 0, light * 0].astype(float))
        fixed, odd = like_photo.same_photos(color, legs, photo)
        self.assertGreater(like_photo.lab(fixed)[:, 0].min(), 80)
        self.assertEqual(odd[photo == "back"].min(), 1)
        self.assertEqual(odd[photo != "back"].max(), 0)
        # 두 장뿐이면 어느 쪽이 맞는지 몰라 가운데로 모은다
        two = photo < "g"
        fixed, odd = like_photo.same_photos(color[two], legs[two], photo[two])
        self.assertEqual(odd.max(), 0)
        np.testing.assert_allclose(like_photo.lab(fixed)[:, 0], 46, atol=1)

    def test_tan_marks_follow_the_bright_photo(self):
        """어두운 방에서 찍힌 사진으로 칠해져도, 무늬가 환하게 찍힌 사진이 있으면 황갈색으로 보인다"""
        black, dark_tan, tan = [10, 1, 1.0], [22, 10, 14.0], [46, 16, 28.0]
        color = np.array(([black] * 50 + [dark_tan] * 10) + ([black] * 50 + [tan] * 10))
        photo = np.repeat([0, 1], 60)
        light, shine = np.ones((200, 3)), np.zeros(200)
        full = like_photo.off_screen(like_photo.unlab(np.array([black] * 150 + [dark_tan] * 50)))
        look = lambda out: like_photo.lab(like_photo.on_screen(out))
        fix = lambda photo, much: look(
            like_photo.bright_tan(full, light, shine, color, np.ones(120), photo, much)
        )
        fixed = fix(photo, 1.0)
        self.assertGreater(fixed[-1, 0], 34)
        self.assertGreater(np.hypot(*fixed[-1, 1:]), 20)
        np.testing.assert_allclose(fixed[0], black, atol=0.5)
        for same in (
            fix(photo, 0.0),
            fix(photo * 0, 1.0),
        ):  # 검은 강아지가 아니거나 견줄 사진이 없다
            np.testing.assert_allclose(same[-1], dark_tan, atol=0.5)


if __name__ == "__main__":
    unittest.main()
