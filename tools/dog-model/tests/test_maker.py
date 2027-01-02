"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

AI 모델과 사진 없이, 부위 값으로 모양을 만드는 식과 서버의 순서만 확인한다.
"""

import asyncio
import base64
import copy
import io
import json
import os
import platform
import tempfile
import threading
import time
import unittest
import uuid
from pathlib import Path
from unittest import mock

import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion, distance_transform_edt, gaussian_filter
from scipy.spatial import cKDTree

from dog_look import models
from dog_maker import (
    bake,
    cam,
    fit_face,
    known_dogs,
    maker,
    paint,
    read_photos,
    rig,
    server,
    shape,
    sticker,
)
from dog_maker.anydog import Any
from dog_maker.later import Aside, Later, urgent
from dog_maker.memory import in_pieces
from dog_maker.stopping import Stopped, check, stop_when
from dog_maker.table import T


def breed_with_ear(kind: str) -> dict:
    return next(values for values in T.values() if values["ear"]["type"] == kind)


class Shape(unittest.TestCase):
    def test_every_ear_type_makes_a_dog_with_two_ears(self):
        for kind in ("drop", "prick", "semi", "button", "rose"):
            with self.subTest(kind):
                dog = Any().load(breed_with_ear(kind))
                points = np.random.default_rng(0).uniform(
                    [-0.12, -0.33, 0.2], [0.12, -0.1, 0.45], (20000, 3)
                )
                points[:, 0] = np.abs(points[:, 0])
                field = dog.ear_field(points.astype(np.float32))
                self.assertTrue(np.isfinite(field).all())
                self.assertGreater((field < 0).sum(), 20)

    def test_eye_moves_smoothly_when_the_head_gets_wider(self):
        """눈 자리가 뚝뚝 끊겨 움직이면 사진에 얼굴을 맞추는 계산이 도중에 멈춘다."""
        values = T["shiba inu"]
        dog = Any().load(values)
        width = values["face"].get("sw", 1.0)
        depths = [
            dog.set(**{**values["face"], "sw": width + step * 0.0005}).EYE[1] for step in range(40)
        ]
        steps = np.diff(depths)
        self.assertLess(np.abs(steps - np.median(steps)).max(), 5e-5)

    def test_empty_space_is_filled_without_moving_the_surface(self):
        """겉면에서 먼 칸은 이웃 값으로 채운다. 겉면 둘레는 하나하나 잰 것과 똑같아야 한다"""
        ball = lambda p: shape.length(p - np.float32([0.03, 0.01, 0])) - 0.031
        x, y, z = (np.arange(-0.05, 0.07, 0.0014, dtype=np.float32) for _ in range(3))
        found = shape.field(ball, x, y, z)
        real = ball(np.stack(np.meshgrid(x, y, z, indexing="ij"), -1))
        near = np.abs(real) < 0.0014
        np.testing.assert_allclose(found[near], real[near], atol=1e-6)
        self.assertTrue(((found < 0) == (real < 0)).all())

    def test_nearest_gives_the_same_answer_as_the_tree(self):
        r = np.random.default_rng(0)
        at, to = r.uniform(-0.2, 0.2, (500, 6)), r.uniform(-0.2, 0.2, (2000, 6))
        for k in (1, 5):
            for found, real in zip(shape.nearest(at, to, k), cKDTree(at).query(to, k), strict=True):
                np.testing.assert_array_equal(found, real)

    def test_grid_gives_the_same_distance_as_the_shape_itself(self):
        """몸을 만들 때 잰 거리를 털을 심을 때 다시 쓴다"""
        ball = lambda p: shape.length(p - np.float32([0, 0.01, 0])) - 0.031
        axes = [np.arange(low, 0.06, 0.0014, dtype=np.float32) for low in (0, -0.05, -0.05)]
        grid = shape.Grid(shape.field(ball, *axes), *axes)
        points = np.random.default_rng(0).uniform(-0.045, 0.045, (5000, 3)).astype(np.float32)
        points = points[np.abs(ball(points)) < 0.002]
        np.testing.assert_allclose(grid(points), ball(points), atol=5e-5)


class KnownDogs(unittest.TestCase):
    def test_place_on_one_dog_is_found_on_a_dog_of_another_size(self):
        parts = np.zeros((4000, len(shape.PARTS)))
        parts[:2000, 0], parts[2000:, 2] = 1, 1
        small = np.random.default_rng(0).uniform([-0.05, -0.2, 0], [0.05, 0.2, 0.3], (4000, 3))
        big = small * [1.5, 1.2, 1.4] + [0, 0.02, 0.01]
        usual = known_dogs.boxes(small, parts)
        moved = known_dogs.common(big, parts, known_dogs.boxes(big, parts), usual)
        np.testing.assert_allclose(moved, small, atol=1e-6)

    def test_borrows_from_the_dogs_that_look_like_the_photo(self):
        known = known_dogs._known()
        dog = 3
        mine = known["seen"][known["dog"] == dog]
        place = known["place"][known["dog"] == dog]
        root, normal, parts = place[:, :3], place[:, 3:6] / 0.02, place[:, 6:] / 0.05
        use = known_dogs.choose([known_dogs.alike([mine])])
        seen = known_dogs.looks(use)
        at = known_dogs.places(use, known_dogs.usual(root, parts), normal, parts)
        np.testing.assert_allclose((mine @ seen.T).max(1), (mine**2).sum(1), rtol=0.05)
        self.assertLess(at.max(), len(root))


class BodyColor(unittest.TestCase):
    def test_finds_the_side_a_photo_was_taken_from(self):
        points = np.random.default_rng(0).uniform([-0.06, -0.25, 0.0], [0.06, 0.25, 0.3], (300, 3))
        for yaw in (0, 80, -80, 180):
            with self.subTest(yaw):
                truth = cam.start(yaw, 15, 0, 1.2, np.array([0, 0, 0.15]))
                seen, _ = cam.proj(points, truth, 900, 600, 800)
                seen[::5] += 150  # 짝을 잘못 지은 자리가 섞여 있어도 찾는다
                found, off = cam.fit_body(points, seen, np.ones(300), 100, 900, 600, 800)
                self.assertLess(off, 0.1)
                again, _ = cam.proj(points, found, 900, 600, 800)
                self.assertLess(np.median(np.abs(again - seen)), 5)

    def test_black_back_is_fur_and_black_belly_is_shade(self):
        row, col = np.mgrid[:4, :12]
        at = np.stack([row.ravel(), col.ravel()], 1).astype(float)
        nothing = np.zeros(len(at))
        shade, all_ = nothing + 0.08, nothing + 1
        back = paint.black_fur(at, row.ravel() < 2, nothing, shade, all_)
        self.assertGreater(back.min(), 0.9)
        belly = paint.black_fur(at, nothing > 0, nothing, shade, all_)
        self.assertEqual(belly.max(), 0)
        collar = paint.black_fur(at, row.ravel() < 2, all_, shade, all_)
        self.assertEqual(collar.max(), 0)
        side = paint.black_fur(at, nothing > 0, nothing, nothing + 0.02, all_)  # 옆구리의 검은 무늬
        self.assertGreater(side.min(), 0.9)

    def test_pitch_black_patch_is_fur_wherever_it_is(self):
        """비글의 새까만 허벅지 무늬: 등까지 이어진 정도가 조금만 달라져도 털과 그늘을 오가면 안 된다"""
        row, col = np.mgrid[:4, :12]
        at = np.stack([row.ravel(), col.ravel()], 1).astype(float)
        nothing = np.zeros(len(at))
        for reach in (0, 6, 15):  # 위를 보는 칸의 수
            patch = paint.black_fur(at, np.arange(48) < reach, nothing, nothing + 0.006, nothing)
            self.assertGreater(patch.min(), 0.9)
        small = paint.black_fur(
            at[:10], nothing[:10] > 0, *(nothing[:10] + v for v in (0, 0.006, 0))
        )
        self.assertEqual(small.max(), 0)  # 발가락 사이 같은 작은 틈

    def test_dark_spot_on_leg_goes_away_only_if_another_photo_shows_it_bright(self):
        up, round_ = np.mgrid[:20, :6]
        at = np.stack([round_.ravel() * 0.008, np.zeros(120), up.ravel() * 0.01], 1)
        color = np.full((120, 3), np.log(0.7))
        spot = np.array([62, 63, 68])
        color[spot] = np.log(0.1)
        same = paint.clear_shade(color, at, np.full(120, 0.1))
        np.testing.assert_allclose(same, color)
        clean = np.exp(paint.clear_shade(color, at, np.full(120, 0.7)))
        self.assertGreater(clean[spot].min(), 0.6)
        color[:60] = np.log(0.05)  # 위쪽이 다 검은 다리는 그대로 둔다
        half = paint.clear_shade(color, at, np.full(120, 0.7))
        np.testing.assert_allclose(half[:36], color[:36])

    def test_looking_only_around_the_dog_does_not_change_the_answer(self):
        """강아지 둘레만 잘라 계산해도, 사진 끝에 걸친 강아지까지 전체로 한 것과 끝자리까지 같다"""
        y, x = np.mgrid[:200, :260]
        pixels = np.random.default_rng(0).integers(0, 256, (200, 260, 3), np.uint8)
        for left, top in ((130, 90), (15, 190)):
            mask = np.hypot(x - left, y - top) < 40
            np.testing.assert_array_equal(paint.depth(mask), distance_transform_edt(mask))
            np.testing.assert_array_equal(paint.inner(mask, 3), binary_erosion(mask, iterations=3))
            inner = binary_erosion(mask, iterations=3).astype(float)
            light = np.log(paint.rgb(pixels) @ paint.LUM + 0.004) * inner
            wide = max(3.0, mask.sum() ** 0.5 / 70)
            fine, rough = (
                gaussian_filter(light, t) / np.maximum(gaussian_filter(inner, t), 1e-3)
                for t in (wide / 5, wide)
            )
            whole = np.median(np.abs(fine - rough)[inner > 0]) / 0.6745
            got = paint.strands_contrast(pixels, mask, inner > 0)
            if platform.machine() in ("x86_64", "AMD64"):
                self.assertEqual(got, whole)
            else:  # 애플 칩에서는 numba와 scipy의 끝자리가 다를 수 있다 (test_fast.py)
                np.testing.assert_allclose(got, whole, rtol=1e-6)

    def test_white_tail_tip_is_seen_behind_the_hip(self):
        y, x = np.mgrid[:300, :400]
        body = ((x - 180) / 110) ** 2 + ((y - 120) / 50) ** 2 < 1
        legs = (y > 120) & (y < 260) & ((abs(x - 110) < 14) | (abs(x - 250) < 14))
        tail = (abs(y - 100 + (x - 280) * 0.6) < 6) & (x > 270) & (x < 340)
        mask = body | legs | tail
        points = np.zeros((17, 2))
        points[[5, 6]], points[[11, 12]] = (100, 120), (250, 120)
        fur = np.full((300, 400, 3), 0.7)
        self.assertTrue(paint.white_tail_tip(fur, mask, points))
        dark = np.where((tail & ~body)[..., None], 0.02, fur)
        self.assertIs(paint.white_tail_tip(dark, mask, points), False)
        self.assertIsNone(paint.white_tail_tip(fur, body | legs, points))

    def test_neighbouring_hairs_take_the_same_photo(self):
        rng = np.random.default_rng(0)
        at = rng.uniform(0, 0.1, (4000, 3)) * [1, 1, 0]
        up = np.tile([0.0, 0.0, 1.0], (4000, 1))
        shake = rng.normal(0, 0.1, 4000)  # 털마다 보이는 정도가 조금씩 다르다
        first = np.clip(0.9 - 8 * at[:, 0] + shake, 0.01, 1)
        second = np.clip(0.1 + 8 * at[:, 0] - shake, 0.01, 1)
        a, b = paint.one_photo([first, second], at, up)
        share = a / (a + b)
        self.assertGreater(share[at[:, 0] < 0.03].min(), 0.95)
        self.assertLess(share[at[:, 0] > 0.07].max(), 0.05)

    def test_ear_seen_across_the_cheek_is_dropped(self):
        at = np.random.default_rng(0).uniform(0, 0.02, (2000, 3)) * [1, 1, 0]
        head, side = np.ones(2000, bool), np.arange(2000) < 1800
        light = np.stack(
            [np.full(2000, 0.1), np.full(2000, 0.8)]
        )  # 정면 사진에는 귀, 옆 사진에는 흰 볼
        sight = np.stack([np.ones(2000), np.where(side, 1.0, 0.0)])
        facing = np.stack([np.full(2000, 0.4), np.full(2000, 0.9)])
        front, right = paint.grazed(light, sight, facing, at, head)
        self.assertGreater(front.min(), 0.9)  # 정면 사진에만 보이는 둘레의 털도 뺀다
        self.assertEqual(right.max(), 0)
        same = paint.grazed(np.full((2, 2000), 0.8), sight, facing, at, head)
        self.assertEqual(same.max(), 0)

    def test_face_with_one_brown_cheek_is_lopsided(self):
        white, brown = np.full(1000, 0.7), np.full(1000, 0.15)
        half = np.arange(1000) < 400
        seen = np.ones(1000, bool)
        self.assertEqual(paint.lopsided(white, seen, white * 0.8), 0)
        self.assertEqual(paint.lopsided(np.where(half, brown, white), seen, white), 1)


class Ear(unittest.TestCase):
    def test_upper_half_of_a_hanging_ear_touches_the_head(self):
        y, x = np.meshgrid(np.linspace(-0.25, -0.12, 60), np.linspace(0, 0.13, 130))
        for breed in ("beagle", "dachshund", "great dane"):
            with self.subTest(breed=breed):
                dog = Any().load(T[breed])
                for down in (0.1, 0.3):  # 귀가 붙은 자리에서 귀 길이의 몇 배 아래인지
                    z = np.full(x.shape, dog.P["eh"] - down * dog.P["el"])
                    points = np.stack([x, y, z], -1).astype(np.float32)
                    ear = points[dog.ear_field(points) < 0]
                    self.assertLess(np.minimum(*dog.bones(ear)).min(), -0.002)

    def test_only_skin_near_the_ear_follows_it(self):
        """귀에서 먼 어깨 살이 귀를 따라가면 옷에 안 가려지고, 고개를 숙일 때 늘어난다"""
        side = (
            np.linspace(0.03, 0.09, 31),
            np.linspace(-0.23, -0.10, 66),
            np.linspace(0.20, 0.37, 86),
        )
        points = np.stack(np.meshgrid(*side), -1).reshape(-1, 3).astype(np.float32)
        for name in ("wire haired dachshund", "otterhound", "standard poodle"):
            with self.subTest(name):
                dog = Any().load(copy.deepcopy(T[name]))
                shape.use(dog)
                rig.setup()
                ear = points[dog.ear_field(points) < 0]
                skin = points[np.abs(shape.sdf(points)) < 0.001]
                far = np.linalg.norm(skin[:, None] - ear[None], axis=-1).min(1) > 0.012
                share = rig.bones(skin)[:, rig.ID["earL"]]
                self.assertGreater(share.max(), 0.9)
                self.assertLess(share[far].max(), 0.2)

    def test_sharing_work_between_cores_does_not_change_the_answer(self):
        shape.use(Any().load(copy.deepcopy(T["standard poodle"])))
        points = np.random.default_rng(0).uniform((-0.1, -0.3, 0), (0.1, 0.25, 0.45), (260_000, 3))
        points = shape.fold(points.astype(np.float32))
        with mock.patch.object(shape, "CORES", 1):
            alone = shape.grad(shape.sdf, points)
        with mock.patch.object(shape, "CORES", 4):
            np.testing.assert_array_equal(shape.grad(shape.sdf, points), alone)

        grid = np.random.default_rng(1).random((21, 34, 27), np.float32)
        np.testing.assert_array_equal(bake._blur(grid, 1.5), gaussian_filter(grid, 1.5))

    def test_working_in_pieces_does_not_change_the_answer(self):
        near = np.random.default_rng(2).random((1000, 40, 9), np.float32)
        np.testing.assert_array_equal(
            in_pieces(lambda at: near[at].mean(1), len(near), 64), near.mean(1)
        )


def photo(color="tan") -> str:
    buffer = io.BytesIO()
    Image.new("RGB", (64, 64), color).save(buffer, "JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()


def json_of(answer) -> dict:
    return json.loads(answer.body)


MY_SCREEN, OTHER_SCREEN = "a" * 32, "b" * 32


class Weight(unittest.TestCase):
    """사진을 고르자마자 만들기 시작하고, 몸무게는 나중에 들어온다"""

    def setUp(self):
        self.breeds = [("toy poodle", 3.0), ("standard poodle", 2.5)]
        self.reads = self.enterContext(
            mock.patch.object(
                maker,
                "read",
                side_effect=lambda _: read_photos.Job({}, {}, {"breeds": self.breeds}, {}),
            )
        )
        self.enterContext(mock.patch.dict(maker._jobs, clear=True))
        self.wider = 1.0  # 몸무게 1kg에 넓어지는 얼굴 폭
        blend = lambda _, kg: {"label": f"{kg}", "face": {"sw": 1 + (kg or 0) * self.wider}}
        self.enterContext(mock.patch.object(fit_face, "prior", blend))
        self.made = []
        self.weight = None
        self.photos = {"front": Image.new("RGB", (8, 8))}

    def make(self, meanwhile=lambda: None):
        def fake(job, step):
            step("face")
            self.made.append(job.weight_kg)
            meanwhile()
            check()  # 단계 사이뿐 아니라 계산하는 도중에도 알아챈다
            return f"{job.weight_kg}".encode()

        with mock.patch.object(maker, "_make", fake):
            return maker.make_dog(self.photos, weight_of=lambda: self.weight)

    def set_weight(self, value):
        self.weight = value

    def test_dog_is_not_made_again_when_weight_changes_nothing(self):
        self.breeds[1] = ("standard poodle", -7.0)  # 몸무게로 점수가 깎여도 원래 거의 안 섞인다
        self.assertEqual(self.make(lambda: self.set_weight(3.0)), b"None")
        self.assertEqual(self.make(), b"None")
        self.assertEqual((self.made, self.reads.call_count), ([None], 1))

    def test_dog_is_not_made_again_when_mixed_breeds_look_alike(self):
        self.wider = 1e-4  # 섞는 비율은 많이 바뀌지만 부위 값은 거의 그대로다
        self.assertEqual(self.make(lambda: self.set_weight(3.0)), b"None")
        self.assertEqual((self.made, self.reads.call_count), ([None], 1))

    def test_starts_over_without_reading_photos_when_weight_changes_the_breeds(self):
        self.assertEqual(self.make(lambda: self.set_weight(3.0)), b"3.0")
        self.assertEqual((self.made, self.reads.call_count), ([None, 3.0], 1))


class Stopping(unittest.TestCase):
    def test_dog_that_was_stopped_continues_after_the_last_finished_step(self):
        self.enterContext(mock.patch.dict(maker._jobs, clear=True))
        job = read_photos.Job({}, {}, {"breeds": [("toy poodle", 3.0)]}, {})
        done, stop = [], [True]

        def work(name, answer):
            def run(*_):
                check()
                done.append(name)
                return answer

            return run

        for name, answer in {
            "read": job,
            "look_ahead": None,
            "fit": ({}, {}),
            "refine": None,
            "look": None,
            "make_body": {"bare": 1},
            "grow": None,
            "color_skin": {"body": 1},
            "plant": (mock.Mock(), None),
            "light": None,
        }.items():
            self.enterContext(mock.patch.object(maker, name, work(name, answer)))
        paint_dog = lambda *args: args[8]() or work("paint", b"dog")()  # args[8]: 그늘을 넣는 함수
        self.enterContext(mock.patch.object(maker, "paint", paint_dog))
        self.enterContext(mock.patch.object(maker, "anydog"))
        self.enterContext(mock.patch.object(maker, "shape"))
        photos = {"front": Image.new("RGB", (8, 8))}
        with stop_when(lambda: stop[0] and "make_body" in done), self.assertRaises(Stopped):
            maker.make_dog(photos)
        stop[0] = False
        self.assertEqual(maker.make_dog(photos), b"dog")
        for name in ("read", "fit", "make_body", "plant", "light", "paint"):
            self.assertEqual(done.count(name), 1, name)
        self.assertEqual(job.begun, {})

    def test_work_on_the_side_stops_by_itself_and_is_not_waited_for(self):
        began, ended, is_over = threading.Event(), threading.Event(), threading.Event()

        def work():
            began.set()
            try:
                while True:
                    check()
                    time.sleep(0.01)
            finally:
                ended.set()

        with self.assertRaises(Stopped), stop_when(is_over.is_set), Aside() as aside:
            aside(work)
            began.wait(5)
            is_over.set()
            raise Stopped
        self.assertTrue(ended.wait(5))  # stop_when을 떠난 뒤에도 그 이유로 멈춘다

    def test_other_work_is_done_while_waiting_for_an_answer(self):
        began, is_done = threading.Event(), threading.Event()

        def slow():
            began.set()
            return is_done.wait(5)

        with Aside() as aside:
            answer = aside(slow)
            aside(is_done.set)  # 옆의 스레드는 slow에 묶여 있다
            began.wait(5)
            self.assertTrue(answer())


class Photos(unittest.TestCase):
    def test_same_photo_is_seen_once_even_at_the_same_time(self):
        seen = []

        def work(image):
            seen.append(image)
            time.sleep(0.05)
            return len(seen)

        look = models.once(work)
        red, blue = Image.new("RGB", (4, 4), "red"), Image.new("RGB", (4, 4), "blue")
        self.assertEqual(models.each(look, [red, red.copy(), red]), [1, 1, 1])
        self.assertEqual((look(blue), len(seen)), (2, 2))

    def test_photo_that_failed_is_tried_again(self):
        work = mock.Mock(side_effect=[MemoryError, "dog"], __name__="work")
        look = models.once(work)
        image = Image.new("RGB", (4, 4))
        with self.assertRaises(MemoryError):
            look(image)
        self.assertEqual(look(image), "dog")

    def test_photo_read_alone_uses_idle_cores(self):
        with (
            mock.patch.object(models, "ALONE", 2),
            mock.patch.object(models.torch, "set_num_threads") as cores,
            models.at_work(),
        ):
            models.use_idle_cores()
            with models.at_work():  # 다른 사진이 들어왔다
                models.use_idle_cores()
            models.use_idle_cores()
        self.assertEqual([call.args[0] for call in cores.call_args_list], [2, 1, 2])

    def test_photos_are_read_before_the_work_put_off(self):
        done = []
        self.enterContext(mock.patch("dog_maker.later.CORES", 2))  # 서버처럼 코어가 둘일 때
        with urgent():
            later = Later(lambda: done.append("later"))
            time.sleep(0.1)
            done.append("photo")
        for _ in range(100):
            if len(done) > 1:
                break
            time.sleep(0.02)
        later()
        self.assertEqual(done, ["photo", "later"])  # 뒤에서 이미 했으면 다시 하지 않는다

    def test_work_put_off_is_done_at_once_when_the_answer_is_needed(self):
        with urgent():
            self.assertEqual(Later(lambda: "cut")(), "cut")

    def test_standing_dog_is_told_from_a_turned_one(self):
        """돌아간 사진을 바로 섰다고 보면 배 사진의 털이 엉뚱한 자리에 칠해진다."""
        points = np.zeros((17, 2))
        for joints, x, y in (
            (models.EYES, 15, 12),
            (models.EARS, 25, 10),
            (models.SHOULDERS, 35, 40),
            (models.HIPS, 80, 40),
            (models.PAWS, 35, 95),
        ):
            points[list(joints)] = x, y
        mask, scores = np.ones((100, 100), bool), np.ones(17)
        for turn in range(4):
            dog = models.Dog(Image.new("RGB", (100, 100)), mask, points, scores)
            self.assertEqual(read_photos._is_standing(dog), turn == 0, f"{turn * 90}도")
            points = np.stack([points[:, 1], 100 - points[:, 0]], 1)
        unseen = models.Dog(dog.image, mask, points, np.zeros(17))
        self.assertFalse(read_photos._is_standing(unseen))


class Sticker(unittest.TestCase):
    def draw(self, **boxes) -> Image.Image | None:
        """방향마다 강아지가 있는 네모(왼쪽, 위, 오른쪽, 아래). None이면 강아지가 없는 사진"""
        dogs, photos = {}, {}
        for number, (angle, box) in enumerate(boxes.items()):
            image = Image.new("RGB", (200, 100), (number * 100, 0, 0))
            photos[angle] = image
            if box:
                mask = np.zeros((100, 200), bool)
                mask[box[1] : box[3], box[0] : box[2]] = True
                dogs[image.tobytes()] = models.Dog(image, mask, np.zeros((17, 2)), np.zeros(17))
        find = mock.patch.object(models, "find_dog", lambda image: dogs.get(image.tobytes()))
        with find:
            data = sticker.make_sticker(photos)
        return data and Image.open(io.BytesIO(data))

    def test_background_is_clear_and_edge_is_white(self):
        picture = self.draw(front=(50, 20, 90, 80))
        self.assertGreater(picture.height, picture.width)
        self.assertLessEqual(picture.height, sticker.SIDE + 2)
        pixels = np.asarray(picture.convert("RGBA"))
        self.assertEqual(pixels[0, 0, 3], 0)
        middle = pixels[pixels.shape[0] // 2]
        self.assertLess(middle[len(middle) // 2, :3].max(), 20)
        edge = middle[np.argmax(middle[:, 3] > 250) + 2]
        self.assertGreater(edge[:3].min(), 235)

    def test_side_photo_is_used_when_the_front_is_cut_off(self):
        whole, cut = (20, 20, 180, 80), (60, 20, 100, 100)
        self.assertGreater(self.draw(front=cut, left=whole).width, sticker.SIDE * 0.9)
        self.assertLess(self.draw(front=cut, left=None).width, sticker.SIDE * 0.7)
        self.assertLess(self.draw(front=cut, left=cut).width, sticker.SIDE * 0.7)

    def test_back_and_belly_are_not_used(self):
        self.assertIsNone(self.draw(back=(20, 20, 180, 80), belly=(20, 20, 180, 80)))


class Server(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(mock.patch.object(server, "FOLDER", Path(folder.name)))
        self.enterContext(mock.patch.dict(server.jobs, clear=True))
        server.waiting.clear()
        server.idle.clear()

    def ask(self, weight_kg: float | None = None, color="tan", **more) -> str:
        body = server.DogRequest.model_validate(
            {"images": [{"angle": "front", "imageUrl": photo(color)}], "weightKg": weight_kg} | more
        )
        answer = server.start(body)
        self.assertEqual(answer.status_code, 202)
        return json_of(answer)["id"]

    def work_once(self, make=lambda photos, on_step, weight: b"dog") -> list[str]:
        """다음 강아지 하나를 만들고 그 번호들을 준다"""
        with mock.patch.object(maker, "make_dog", make):
            job = server._next()
            server.work_on(job)
        return job.ids

    def status(self, dog_id: str) -> str | None:
        return json_of(server.status(uuid.UUID(dog_id))).get("status")

    def test_same_photo_is_made_once_and_file_is_served(self):
        first, second = self.ask(), self.ask()
        self.assertEqual(first, second)
        self.assertEqual(len(server.waiting), 1)
        self.work_once()
        self.assertEqual(self.status(first), "done")
        self.assertEqual(server.dog_bin(uuid.UUID(first)).status_code, 200)
        self.assertIsNone(server.jobs[first].body)

    def test_order_of_photos_does_not_matter(self):
        images = [{"angle": angle, "imageUrl": photo()} for angle in ("right", "front")]
        ids = {
            json_of(server.start(server.DogRequest.model_validate({"images": given})))["id"]
            for given in (images, images[::-1])
        }
        self.assertEqual((len(ids), len(server.waiting)), (1, 1))

    def test_weight_that_comes_later_joins_the_dog_being_made(self):
        early = self.ask()
        later = []
        weights = []

        def make(photos, on_step, weight_of):
            weights.append(weight_of())
            if not later:
                later.append(self.ask(4.2))
            return f"dog {weight_of()}".encode()

        self.work_once(make)
        self.assertNotEqual(early, later[0])
        self.assertEqual(server.waiting, [])
        self.assertEqual(weights, [None, 4.2])  # 넣은 몸무게로 다시 확인한다
        for dog_id in (early, later[0]):
            self.assertEqual(json_of(server.status(uuid.UUID(dog_id)))["status"], "done")
            self.assertEqual(server._file(dog_id).read_bytes(), b"dog 4.2")

    def test_weight_corrected_before_saving_replaces_the_first_one(self):
        self.ask(draftId=MY_SCREEN, isEarly=True)
        first = self.ask(4.2, draftId=MY_SCREEN, isEarly=True)
        second = self.ask(5.0, draftId=MY_SCREEN, isEarly=True)
        self.assertEqual([job.weight_kg for job in server.waiting], [5.0])
        self.assertNotIn(first, server.jobs)
        self.work_once(lambda photos, on_step, weight_of: f"dog {weight_of()}".encode())
        self.assertEqual(server._file(second).read_bytes(), b"dog 5.0")
        self.assertFalse(server._file(first).exists())  # 5kg으로 만든 것을 4.2kg 것으로 두지 않는다

    def test_weight_typed_on_another_screen_does_not_change_a_saved_dog(self):
        self.ask()
        self.ask(4.2)
        self.ask(5.0, draftId=MY_SCREEN, isEarly=True)
        self.assertEqual([job.weight_kg for job in server.waiting], [4.2, 5.0])

    def test_changing_a_photo_stops_the_dog_being_made(self):
        old = self.ask(draftId=MY_SCREEN, isEarly=True)
        new = []

        def make(photos, on_step, weight_of):
            check()
            new.append(self.ask(color="black", draftId=MY_SCREEN, isEarly=True))
            check()
            self.fail("사진을 바꿨는데 계속 만듦")

        self.work_once(make)
        self.assertIsNone(self.status(old))
        self.assertFalse(server._file(old).exists())
        self.assertEqual([job.ids for job in server.waiting], [new])

    def test_removing_the_photos_stops_everything_of_that_screen(self):
        mine, both = self.ask(draftId=MY_SCREEN, isEarly=True), self.ask(3.0, "black")
        self.ask(3.0, "black", draftId=MY_SCREEN)
        self.assertEqual(server.leave_draft(uuid.UUID(MY_SCREEN)).status_code, 204)
        self.assertIsNone(self.status(mine))
        self.assertEqual([job.ids for job in server.waiting], [[both]])  # 저장한 강아지는 만든다

    def test_dog_of_another_screen_is_not_stopped(self):
        dog_id = self.ask(draftId=MY_SCREEN, isEarly=True)
        self.assertEqual(self.ask(draftId=OTHER_SCREEN, isEarly=True), dog_id)
        self.ask(color="black", draftId=MY_SCREEN, isEarly=True)
        self.assertEqual(self.work_once(), [dog_id])

    def test_person_who_waits_goes_first_and_early_dog_continues_later(self):
        early = self.ask(draftId=MY_SCREEN, isEarly=True)
        waits = []

        def make(photos, on_step, weight_of):
            waits.append(self.ask(4.2, "black", draftId=OTHER_SCREEN))
            check()
            self.fail("기다리는 사람에게 비켜 주지 않음")

        self.work_once(make)
        self.assertEqual(self.status(early), "waiting")
        self.assertEqual(self.work_once(), waits)
        self.assertEqual(self.work_once(), [early])
        self.assertEqual(self.status(early), "done")

    def test_early_dog_is_not_stopped_after_the_person_confirms(self):
        dog_id = self.ask(draftId=MY_SCREEN, isEarly=True)

        def make(photos, on_step, weight_of):
            self.assertEqual(self.ask(draftId=MY_SCREEN), dog_id)
            self.ask(4.2, "black", draftId=OTHER_SCREEN)
            check()
            return b"dog"

        self.work_once(make)
        self.assertEqual(self.status(dog_id), "done")

    def test_early_dogs_do_not_push_out_people_who_wait(self):
        for number in range(server.MAX_EARLY):
            self.ask(color=(number * 20, 0, 0), draftId=uuid.uuid4().hex, isEarly=True)
        full = server.DogRequest.model_validate(
            {"images": [{"angle": "front", "imageUrl": photo("red")}], "isEarly": True}
        )
        self.assertEqual(server.start(full).status_code, 503)
        waits = self.ask(color="blue")
        self.assertEqual(self.work_once(), [waits])

    def test_dog_made_the_old_way_is_shown_until_the_new_one_is_done(self):
        old = self.ask()
        self.work_once()
        with mock.patch.object(server, "VERSION", server.VERSION + 1):
            self.assertEqual(self.status(old), "old")
            self.assertEqual(Path(server.dog_bin(uuid.UUID(old)).path).read_bytes(), b"dog")
            new = self.ask()
            self.assertNotEqual(new, old)
            self.assertEqual(self.status(new), "waiting")
            with mock.patch.object(server, "OLDEST", server.VERSION):
                self.assertIsNone(self.status(old))

    def test_no_dog_is_reported_and_can_be_tried_again(self):
        def no_dog(photos, on_step, weight):
            raise maker.NoDog

        dog_id = self.ask()
        self.work_once(no_dog)
        answer = json_of(server.status(uuid.UUID(dog_id)))
        self.assertEqual((answer["status"], answer["failureReason"]), ("failed", "no_dog"))
        self.ask()
        self.assertEqual(len(server.waiting), 1)

    def test_two_people_are_made_together(self):
        first, second = self.ask(), self.ask(color="black")
        self.assertEqual([server._next(0).ids, server._next(1).ids], [[first], [second]])
        self.assertEqual([self.status(first), self.status(second)], ["working", "working"])

    def test_first_maker_goes_first_when_both_are_free(self):
        taken = []
        beside = threading.Thread(target=lambda: taken.append(server._next(1)), daemon=True)
        beside.start()
        while 1 not in server.idle:
            time.sleep(0.01)
        server.idle.add(0)
        first = self.ask()
        time.sleep(0.1)
        self.assertEqual(taken, [])
        self.assertEqual(server._next(0).ids, [first])
        second = self.ask(color="black")
        beside.join(5)
        self.assertEqual(taken[0].ids, [second])

    def test_early_dog_goes_on_while_another_maker_is_free(self):
        self.ask(draftId=MY_SCREEN, isEarly=True)
        early = server._next(0)
        server.idle.add(1)
        self.ask(color="black")
        self.assertFalse(server._must_stop(early))
        server.idle.clear()
        self.assertTrue(server._must_stop(early))

    def test_only_as_many_early_dogs_as_needed_make_room(self):
        self.ask(draftId=MY_SCREEN, isEarly=True)
        older = server._next(0)
        self.ask(color="blue", draftId=OTHER_SCREEN, isEarly=True)
        newer = server._next(1)
        self.ask(color="black")
        self.assertEqual([server._must_stop(older), server._must_stop(newer)], [False, True])
        self.ask(color="red")
        self.assertEqual([server._must_stop(older), server._must_stop(newer)], [True, True])

    def test_stopped_dog_goes_back_to_the_maker_that_began_it(self):
        self.ask(draftId=MY_SCREEN, isEarly=True)
        other = server._next(0)
        self.ask(color="blue", draftId=OTHER_SCREEN, isEarly=True)
        mine = server._next(1)
        other.status = mine.status = "waiting"
        server.waiting.extend([other, mine])
        self.assertIs(server._next(1), mine)

    def test_photo_picked_on_the_screen_is_read_early(self):
        read = threading.Event()
        body = server.Photo(angle="front", imageUrl=photo())
        self.enterContext(mock.patch.object(server.is_ready, "wait"))
        with mock.patch.object(read_photos, "see", side_effect=lambda image: read.set()):
            self.assertEqual(asyncio.run(server.read_early(body)).status_code, 202)
            self.assertTrue(read.wait(5))
        bad = server.Photo(angle="front", imageUrl="data:image/png;base64,AAAA")
        self.assertEqual(asyncio.run(server.read_early(bad)).status_code, 422)

    def test_sticker_is_a_picture_or_a_reason(self):
        self.enterContext(mock.patch.object(server.is_ready, "wait"))
        body = server.LookRequest.model_validate(
            {"images": [{"angle": "front", "imageUrl": photo()}]}
        )
        for made, status in ((b"picture", 200), (None, 422)):
            with mock.patch.object(sticker, "make_sticker", return_value=made):
                self.assertEqual(asyncio.run(server.sticker(body)).status_code, status)
        broken = mock.patch.object(sticker, "make_sticker", side_effect=OSError)
        with broken, self.assertLogs("uvicorn.error", "ERROR"):
            self.assertEqual(asyncio.run(server.sticker(body)).status_code, 500)

    def test_server_keeps_going_when_ai_cannot_be_loaded_early(self):
        broken = mock.patch.object(read_photos, "ready", side_effect=OSError("offline"))
        with broken, self.assertLogs("uvicorn.error", "ERROR"):
            server._get_ready()

    def test_old_files_are_removed(self):
        old = server.FOLDER / "old.bin"
        old.write_bytes(b"dog")
        with mock.patch.object(time, "time", return_value=time.time() + server.KEEP_SECONDS + 60):
            server._clean()
        self.assertFalse(old.exists())

    def test_dog_that_is_still_looked_at_is_kept(self):
        dog_id = self.ask()
        self.work_once()
        file = server._file(dog_id)
        long_ago = time.time() - server.KEEP_SECONDS - 60
        os.utime(file, (long_ago, long_ago))
        self.assertEqual(json_of(server.status(uuid.UUID(dog_id)))["status"], "done")
        server._clean()
        self.assertTrue(file.exists())


class WhiteFur(unittest.TestCase):
    """흰 털이 있는 강아지의 흰 몸이 누레지지 않는지"""

    WHITE = np.array([0.60, 0.60, 0.56])
    TAN = np.array([0.30, 0.15, 0.06])

    def cells(self, *colors):
        return np.repeat(np.array(colors), 20, 0)

    def test_redder_face_does_not_tint_white_body(self):
        fix = np.log([1.6, 1.3, 1.25])  # 얼굴의 갈색끼리 견준 값
        top, white = paint.white_fur(self.cells(self.WHITE), 1.0)
        before, after = self.WHITE, self.WHITE * np.exp(paint.white_kept(top, white, fix))
        self.assertLess((before * np.exp(fix))[2] / (before * np.exp(fix))[0], 0.75)
        self.assertGreater(after[2] / after[0], 0.90)
        self.assertAlmostEqual(after @ paint.LUM, before * np.exp(fix) @ paint.LUM, delta=0.01)

    def test_dog_without_white_fur_is_left_alone(self):
        fix = np.log([1.6, 1.3, 1.25])
        for cells, much in ((self.cells(self.TAN), 1.0), (self.cells(self.WHITE), 0.0)):
            top, white = paint.white_fur(cells, much)
            np.testing.assert_allclose(paint.white_kept(top, white, fix), fix, atol=1e-6)

    def test_only_the_shade_of_white_fur_loses_its_tint(self):
        shade, cream = np.array([0.25, 0.20, 0.15]), np.array([0.62, 0.55, 0.40])
        cells = self.cells(self.WHITE, self.WHITE, self.WHITE, shade, self.TAN, cream)
        top, white = paint.white_fur(cells, 1.0)
        out = paint.white_shade(cells, top, white)
        self.assertGreater(out[60, 2] / out[60, 0], 0.90)
        self.assertAlmostEqual(out[60] @ paint.LUM, shade @ paint.LUM, places=3)
        np.testing.assert_allclose(out[80:], cells[80:], atol=1e-6)

    def test_red_brown_follows_the_brighter_photo(self):
        seen = {k: np.ones(400, bool) for k in ("front", "right")}
        red = np.tile([0.16, 0.055, 0.03], (400, 1))
        colors = {"front": red, "right": np.tile(self.TAN, (400, 1))}
        fixed = dict(paint.same_brown(colors, seen))
        self.assertEqual(list(fixed), ["front"])
        self.assertAlmostEqual(fixed["front"][0, 0] / fixed["front"][0, 1], 2.0, delta=0.1)
        colors["front"] = colors["right"] * 0.5
        self.assertEqual(dict(paint.same_brown(colors, seen)), {})


if __name__ == "__main__":
    unittest.main()
