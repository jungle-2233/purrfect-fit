"""눈의 크기와 색이 사진과 같은지, 귀가 사진의 귀만 한지."""

import re
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
from dog_maker import eyes, fit_face, read_photos
from PIL import Image, ImageDraw

SIDES = {40: -1, 100: 1}  # 사진 속 눈의 x 자리 → 3D의 어느 쪽 눈인지


def eye_photo(*irises, fur=(150, 120, 90), wide=8):
    """irises의 색인 눈 둘을 털 위에 그린 사진. 가운데에는 까만 동공이 있다"""
    image = Image.new("RGB", (140, 120), fur)
    draw = ImageDraw.Draw(image)
    for x, color in zip(SIDES, irises):
        draw.ellipse([x - wide, 60 - wide, x + wide, 60 + wide], fill=color)
        draw.ellipse([x - 3, 57, x + 3, 63], fill=(8, 7, 7))
    return image


def job(image, *kinds, size=(-1.5, -1.6)):
    """kinds: 눈마다 (파랑, 호박색, 갈색, 까망, 안 보임)일 정도"""
    points = dict(eyes=[(x, 60, 0.9) for x in SIDES])
    photo = dict(pt=points, eye=dict(kinds=kinds, size=[size] * 2))
    return read_photos.Job(dict(front=image), {}, dict(photos=dict(front=photo)), {})


def irises(*args, breeds=None, pale=False):
    side = lambda _, at: SIDES[int(at[0])]
    found, _ = eyes.irises(job(*args), breeds or {}, side, lambda _: 1.0, lambda *_: pale)
    return found


BLUE = (0.90, 0.02, 0.02, 0.04, 0.02)
AMBER = (0.02, 0.80, 0.10, 0.05, 0.03)
DARK = (0.01, 0.01, 0.03, 0.90, 0.05)


class Color(unittest.TestCase):
    def test_husky_with_one_blue_eye(self):
        found = irises(
            eye_photo((150, 190, 225), (70, 40, 22)), BLUE, DARK, breeds={"siberian husky": 1.0}
        )
        self.assertEqual({s: blue for s, (blue, _) in found.items()}, {-1: True, 1: False})
        self.assertGreater(found[-1][1][2], found[-1][1][0])
        self.assertGreater(found[1][1][0], found[1][1][2])

    def test_small_odd_eyes_are_split_only_when_two_photos_agree(self):
        """작게 찍힌 짝눈은 한쪽만 파랗다고 어중간하게 읽힌다. 두 사진이 같은 쪽을 가리키면 믿는다"""
        image = eye_photo((120, 130, 140), (60, 45, 35))
        faint, dim = (0.45, 0, 0.07, 0.40, 0.08), (0.21, 0, 0.07, 0.60, 0.12)
        side = lambda _, at: SIDES[int(at[0])]
        for second, blue in (((faint, dim), {-1: True, 1: False}), ((dim, faint), None)):
            two = job(image, faint, dim)
            two.images["left"] = image
            two.read["photos"]["left"] = job(image, *second).read["photos"]["front"]
            found, _ = eyes.irises(
                two, {"siberian husky": 1.0}, side, lambda _: 1.0, lambda *_: False
            )
            now = {s: b for s, (b, _) in found.items()}
            self.assertEqual(now, blue or {-1: now[1], 1: now[1]})

    def test_sky_in_a_brown_eye_is_not_a_blue_iris(self):
        """그런 품종이 아니면, 한 번 푸르게 읽힌 눈은 비친 하늘이다"""
        found = irises(
            eye_photo((150, 190, 225), (150, 190, 225)),
            (0.6, 0, 0.1, 0.3, 0),
            DARK,
            breeds={"maltese": 1.0},
        )
        self.assertFalse(found[-1][0] or found[1][0])

    def test_light_brown_eyes_are_lighter_than_dark_eyes(self):
        bright = lambda found: float(found[1][1] @ eyes.LUM)
        amber = bright(irises(eye_photo(*[(190, 130, 50)] * 2), AMBER, AMBER))
        dark = bright(irises(eye_photo(*[(28, 18, 14)] * 2), DARK, DARK))
        self.assertGreater(amber, 3 * dark)
        self.assertLess(dark, 0.03)

    def test_pale_eyes_that_look_closed(self):
        """밝은 털과 비슷하게 밝은 비즐라의 눈은 감은 눈으로 읽히지만 까만 눈이 아니다. 말티즈라면 눈을 덮은 털이다"""
        look = lambda breed, iris: irises(
            eye_photo(iris, iris, fur=(205, 160, 90)),
            *[(0.1, 0.02, 0.15, 0.23, 0.5)] * 2,
            breeds={breed: 1.0},
        )[1][1]
        pale = look("vizsla", (185, 165, 120))
        self.assertGreater(pale @ eyes.LUM, 0.11)
        self.assertGreater(pale[1], 0.7 * pale[0])  # 분홍빛이 아니다
        self.assertLess(look("maltese", (185, 165, 120)) @ eyes.LUM, 0.08)
        self.assertLess(look("vizsla", (40, 26, 18)) @ eyes.LUM, 0.08)

    def test_no_photo_of_the_eyes(self):
        read = read_photos.Job({}, {}, dict(photos=dict(back=dict(eye=None))), {})
        self.assertEqual(eyes.irises(read, {}, None, None, None), ({}, None))


class Size(unittest.TestCase):
    def test_small_eyes_come_out_small(self):
        """같은 품종이라도 눈이 작게 찍힌 강아지는 작은 눈이 된다"""
        small, big = (
            eyes.size(job(eye_photo(*[(20, 14, 12)] * 2, wide=w), DARK, DARK, size=s), 0.3)[0]
            for w, s in ((5, (-1.9, -2.0)), (10, (-1.3, -1.4)))
        )
        self.assertLess(small, 0.8 * big)

    def test_breed_size_when_the_eyes_are_hidden(self):
        read = read_photos.Job({}, {}, dict(photos=dict(back=dict(eye=None))), {})
        self.assertLess(eyes.size(read, 0.25)[0], eyes.size(read, 0.35)[0])


class Server(unittest.TestCase):
    def test_every_sentence_is_read_before_the_server_starts(self):
        """ready()는 문장을 읽는 부분을 지운다. 그 목록에 없는 문장을 묻는 코드가 있으면 서버에서만 모든 강아지가 실패한다"""
        known = set()
        gone = mock.Mock()
        with (
            mock.patch.multiple(
                read_photos,
                reader=gone,
                dino_model=gone,
                known_dogs=gone,
                give_back=gone,
                _warm_up=gone,
                gc=gone,
            ),
            mock.patch.object(read_photos.models, "touch"),
            mock.patch.object(read_photos.models, "_load", return_value=(gone, gone)),
            mock.patch.object(read_photos.models, "each", lambda _, texts: known.update(texts)),
        ):
            read_photos.ready()
        asked = []
        view = np.ones(eyes.FIT["view"].shape[0])
        model = mock.MagicMock()
        model.logit_scale.exp().item.return_value = 1.0
        see = lambda texts: asked.append(tuple(texts)) or view
        with (
            mock.patch.object(read_photos.models, "see_texts", see),
            mock.patch.object(read_photos.models, "_load", return_value=(model, gone)),
        ):
            eyes.share(view)
            read_photos.versus(view, read_photos.MERLE, read_photos.NOT_MERLE)
        self.assertGreater(len(asked), 7)
        self.assertEqual([t for t in asked if t not in known], [])
        # versus에 새 문장을 넣고 ready()에는 안 넣는 일이 없게, 코드에 적힌 이름도 견준다
        code = Path(read_photos.__file__).read_text(encoding="utf-8")
        body = code.split("def ready():")[1].split("\ndef ")[0]
        for names in re.findall(r"versus\(\w+, (\w+), (\w+)\)", code):
            for name in names:
                if name.isupper():
                    self.assertIn(name, body)


class CloseUp(unittest.TestCase):
    def test_face_that_fills_the_photo_has_no_tail_to_measure(self):
        """얼굴만 크게 찍으면 엉덩이가 사진 밖이라, 꼬리를 재려다 멈췄다"""
        for shoulder, hip in ((50, -30), (140, 40)):
            with self.subTest(hip=hip):
                points = np.full((17, 2), 50.0)
                points[[5, 6], 0], points[[11, 12], 0] = shoulder, hip
                seen = mock.Mock(mask=np.ones((100, 100), bool), points=points, scores=np.ones(17))
                read = read_photos.Job({}, dict(left=seen), dict(photos=dict(left={})), {})
                self.assertEqual(fit_face._tail_seen(read), (None, 0))


if __name__ == "__main__":
    unittest.main()
