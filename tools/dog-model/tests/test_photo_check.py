"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

AI 모델과 사진 없이, 고른 사진의 문제를 알리는 기준과 서버의 답을 확인한다.
"""

import base64
import io
import json
import unittest
from unittest import mock

import numpy as np
from PIL import Image

from dog_look import models
from dog_maker import photo_check, read_photos, server

FACE = ([(100, 90, 0.9), (130, 90, 0.9)], (115, 110, 0.9), 80)
NO_FACE = ([], None, 80)
ONE_EYE = ([(40, 50, 0.9)], (20, 60, 0.9), 80)


def joints(nose, ears, shoulder: float, hip: float) -> np.ndarray:
    """코와 귀의 자리와 어깨, 엉덩이의 가로 자리만 정한 관절. 강아지의 키는 200이다"""
    points = np.zeros((17, 2))
    points[models.NOSE] = nose
    points[list(models.EARS)] = ears
    points[list(models.SHOULDERS), 0], points[list(models.HIPS), 0] = shoulder, hip
    return points


FROM_FRONT = joints((100, 80), ((70, 40), (130, 40)), 100, 110)
FROM_SIDE = joints((20, 60), ((70, 40), (74, 42)), 80, 180)  # 왼쪽 옆모습
HALF_TURNED = joints((20, 80), ((30, 40), (70, 40)), 80, 180)
LOOKING_HERE = joints((40, 60), ((10, 40), (70, 40)), 80, 180)  # 몸은 옆, 얼굴은 정면


def picture(light: float = 0.8, dog: int = 200, block: int = 3) -> Image.Image:
    """회색 바탕에 무늬가 있는 네모 강아지. block이 크면 무늬가 굵어 흐린 사진과 같다"""
    size = 300
    tiles = np.random.default_rng(0).random((size, size)) * 0.5 + 0.5
    gray = np.full((size, size), 0.9) * light
    gray[:dog, :dog] = tiles[:dog, :dog] * light
    image = Image.fromarray((gray * 255).astype(np.uint8)).convert("RGB")
    return image if block == 3 else image.resize((block, block)).resize((size, size))


class PhotoCheck(unittest.TestCase):
    def problem(
        self, image, angle="front", dog=200, face=FACE, other=0.0, points=FROM_FRONT
    ) -> str | None:
        mask = np.zeros((image.height, image.width), bool)
        mask[:dog, :dog] = True
        found = models.Dog(image, mask, points, np.ones(17), other)
        with (
            mock.patch.object(models, "find_dog", return_value=found if dog else None),
            mock.patch.object(read_photos, "see_face", return_value=face),
        ):
            return photo_check.problem_of(image, angle)

    def test_good_photo_has_no_problem(self):
        self.assertIsNone(self.problem(picture()))

    def test_dog_and_face_are_needed(self):
        self.assertEqual(self.problem(picture(), dog=0), "no_dog")
        self.assertEqual(self.problem(picture(), face=NO_FACE), "no_face")
        self.assertIsNone(self.problem(picture(), face=(FACE[0], None, 80)), "눈만 보여도 된다")

    def test_face_is_not_asked_of_other_sides(self):
        for angle in ("left", "right", "back", "belly"):
            self.assertIsNone(self.problem(picture(), angle, face=NO_FACE), angle)

    def test_front_needs_a_face_looking_here(self):
        for points in (FROM_SIDE, HALF_TURNED):
            self.assertEqual(self.problem(picture(), face=ONE_EYE, points=points), "side_face")
            self.assertEqual(self.problem(picture(), face=NO_FACE, points=points), "no_face")
            self.assertIsNone(self.problem(picture(), points=points), "두 눈을 찾았으면 정면이다")
        for points in (FROM_FRONT, LOOKING_HERE):
            self.assertIsNone(self.problem(picture(), face=ONE_EYE, points=points))

    def test_other_sides_need_the_body_seen_from_the_side(self):
        for angle in ("left", "right", "back"):
            self.assertEqual(self.problem(picture(), angle, points=FROM_FRONT), "front_view", angle)
            for points in (FROM_SIDE, LOOKING_HERE):
                self.assertIsNone(self.problem(picture(), angle, points=points), angle)
            for face in (ONE_EYE, NO_FACE):  # 뒷모습이나 고개를 돌린 사진
                self.assertIsNone(self.problem(picture(), angle, face=face), angle)
        self.assertIsNone(self.problem(picture(), "belly", points=FROM_FRONT))

    def test_left_and_right_may_be_swapped(self):
        """3D를 만들 때 방향을 스스로 알아봐서, 칸을 바꿔 넣어도 똑같이 나온다"""
        for angle in ("left", "right"):
            self.assertIsNone(self.problem(picture(), angle, face=ONE_EYE, points=FROM_SIDE), angle)

    def test_light(self):
        self.assertEqual(self.problem(picture(0.15)), "too_dark")
        self.assertEqual(self.problem(picture(0.35)), "dark")
        self.assertEqual(self.problem(Image.new("RGB", (300, 300), "white")), "bright")

    def test_small_blurry_and_many(self):
        self.assertEqual(self.problem(picture(dog=60), dog=60), "small")
        self.assertEqual(self.problem(picture(block=12)), "blurry")
        self.assertEqual(self.problem(picture(), other=0.8), "many")
        self.assertIsNone(self.problem(picture(), other=0.2), "뒤에 작게 나온 강아지")


class OtherAnimals(unittest.TestCase):
    def test_same_dog_found_twice_is_one_dog(self):
        body, head, next_dog = (0, 0, 100, 200), (10, 0, 90, 80), (110, 0, 200, 200)
        self.assertGreater(models._shared(body, head), 0.6)
        self.assertEqual(models._shared(body, next_dog), 0)


class CheckAnswer(unittest.TestCase):
    def setUp(self):
        file = io.BytesIO()
        picture().save(file, "PNG")
        data = "data:image/png;base64," + base64.b64encode(file.getvalue()).decode()
        self.body = server.Photo(angle="front", imageUrl=data)
        self.enterContext(mock.patch.object(server.is_ready, "is_set", return_value=True))
        self.early = self.enterContext(mock.patch.object(server.early, "submit"))

    def ask(self, **problem):
        with mock.patch.object(photo_check, "problem_of", **problem):
            answer = server.check(self.body)
        return answer.status_code, json.loads(answer.body)

    def test_answers_and_goes_on_reading(self):
        self.addCleanup(server.early_room.release)
        self.assertEqual(self.ask(return_value="dark"), (200, {"problem": "dark"}))
        self.early.assert_called_once()

    def test_big_photo_is_made_small_like_when_making(self):
        file = io.BytesIO()
        Image.new("RGB", (4000, 2000)).save(file, "PNG")
        data = base64.b64encode(file.getvalue()).decode()
        self.body.imageUrl = "data:image/png;base64," + data
        with mock.patch.object(photo_check, "problem_of", return_value="no_dog") as problem_of:
            server.check(self.body)
        self.assertEqual(problem_of.call_args.args[0].size, (1600, 800))

    def test_photo_without_a_dog_is_not_read_further(self):
        self.assertEqual(self.ask(return_value="no_dog"), (200, {"problem": "no_dog"}))
        self.early.assert_not_called()

    def test_failure_gives_the_place_back(self):
        for _ in range(server.MAX_EARLY + 1):
            with self.assertLogs("uvicorn.error", "ERROR"):
                self.assertEqual(self.ask(side_effect=OSError)[0], 500)
        self.early.assert_not_called()

    def test_busy_when_ai_is_not_ready(self):
        with mock.patch.object(server.is_ready, "is_set", return_value=False):
            self.assertEqual(self.ask(return_value=None)[0], 503)

    def test_unreadable_photo(self):
        self.body.imageUrl = "data:image/png;base64,AAAA"
        self.assertEqual(self.ask(return_value=None)[0], 422)


if __name__ == "__main__":
    unittest.main()
