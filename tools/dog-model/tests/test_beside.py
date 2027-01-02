"""강아지 한 마리를 여러 프로세스로 나눠 만들기(beside.py, look.py). AI는 부르지 않는다."""

import copy
import os
import sys
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import numpy as np

from dog_maker import beside, coat, fit_face, look, paint, shape
from dog_maker.anydog import Any
from dog_maker.stopping import Stopped, stop_when
from dog_maker.table import T

HERE = str(Path(__file__).parent)  # 옆에 켜는 프로세스도 이 파일을 찾는다
sys.path.insert(0, HERE)


def who(value):
    return os.getpid(), value


def twice(array):
    return {"array": array * 2, "name": "두 배"}


def fail(boss, value):
    """맡긴 쪽에서만 답을 낸다"""
    if os.getpid() != boss:
        raise ValueError
    return value


def die(boss, value):
    if os.getpid() != boss:
        os._exit(1)
    return value


def size_of(array):
    return array.nbytes


def slow_array(seconds, size):
    time.sleep(seconds)
    return np.zeros(size, np.uint8)


def slow(seconds):
    time.sleep(seconds)
    return seconds


@unittest.skipUnless(hasattr(os, "memfd_create"), "옆 프로세스는 리눅스에서만 켠다")
class Beside(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enterClassContext(mock.patch.object(beside, "ON", True))
        path = os.pathsep.join([HERE, *filter(None, [os.environ.get("PYTHONPATH")])])
        cls.enterClassContext(mock.patch.dict(os.environ, PYTHONPATH=path))
        cls.addClassCleanup(beside._team.stop)
        # 이 파일을 python -m unittest discover tests로 부르면 이름이 test_beside라서 저쪽에서도 찾는다
        cls.wait()

    @classmethod
    def wait(cls):
        until = time.time() + 90
        while not beside._team.is_ready():
            assert time.time() < until, "옆 프로세스가 안 켜진다"
            time.sleep(0.05)

    def test_work_is_shared_and_answers_come_back_in_order(self):
        answers = beside.share(who, [(n,) for n in range(5)])
        self.assertEqual([value for _, value in answers], [0, 1, 2, 3, 4])
        workers = [worker for worker, _ in answers]
        self.assertEqual(workers[0], os.getpid())
        self.assertEqual(len(set(workers)), beside.how_many())

    def test_arrays_of_any_size_come_back_whole_and_can_be_changed(self):
        for size in (0, 10, 3_000_000):
            with self.subTest(size):
                arrays = [np.arange(size, dtype=np.float32) + k for k in range(3)]
                for array, answer in zip(arrays, beside.share(twice, [(a,) for a in arrays])):
                    np.testing.assert_array_equal(answer["array"], array * 2)
                    answer["array"] += 1
                    self.assertEqual(answer["name"], "두 배")

    def test_what_fails_there_is_done_here(self):
        with self.assertLogs(beside.log, "WARNING"):
            answers = beside.share(fail, [(os.getpid(), n) for n in range(3)])
        self.assertEqual(answers, [0, 1, 2])
        self.assertTrue(beside._team.is_ready())

    def test_dead_process_is_replaced(self):
        with self.assertLogs(beside.log, "WARNING"):
            answers = beside.share(die, [(os.getpid(), n) for n in range(3)])
        self.assertEqual(answers, [0, 1, 2])
        self.assertEqual(beside.share(who, [(7,), (8,)]), [(os.getpid(), 7), (os.getpid(), 8)])
        self.wait()
        self.assertNotEqual(beside.share(who, [(7,), (8,)])[1][0], os.getpid())

    def test_silent_process_is_not_waited_for_forever(self):
        with mock.patch.object(beside, "LIMIT", 0.1), self.assertLogs(beside.log, "WARNING"):
            self.assertEqual(beside.share(slow, [(0,), (0.5,)]), [0, 0.5])
        self.wait()

    def test_process_that_never_starts_is_given_up(self):
        team = beside._Team()
        self.addCleanup(team.stop)
        with (
            mock.patch.object(beside.sys, "executable", "/bin/false"),
            self.assertLogs(beside.log, "WARNING"),
        ):
            until = time.time() + 20
            while team._tries < beside.TRIES or team.lines:
                self.assertFalse(team.is_ready())
                self.assertLess(time.time(), until)
                time.sleep(0.01)
            self.assertFalse(team.is_ready())
        self.assertIsNone(team._process)

    def test_dog_nobody_wants_is_not_waited_for(self):
        """기다리다 떠난 답이 뒤늦게 와도 다음 물음의 답으로 쓰지 않는다"""
        began = time.time()
        with self.assertRaises(Stopped), stop_when(lambda: time.time() > began + 0.1, Stopped):
            beside.share(slow, [(0,), (0.5,)])
        self.assertLess(time.time() - began, 0.4)
        self.assertEqual(beside.share(slow, [(0.01,), (0.02,), (0.03,)]), [0.01, 0.02, 0.03])

    def test_answer_left_behind_does_not_block_what_is_sent_next(self):
        """큰 답을 안 읽고 떠난 뒤에 큰 것을 보내도 멈추거나 실패하지 않는다"""
        small = np.zeros(1, np.uint8)
        for left in (10_000, 240_000, 450_000, 1_500_000):
            for size in (50_000, 600_000, 718_000, 1_500_000):
                with self.subTest(left=left, size=size):
                    until = time.time() + 0.05
                    with self.assertRaises(Stopped), stop_when(lambda: time.time() > until):
                        beside.share(slow_array, [(0, 1), (0.15, left), (0.15, left)])
                    time.sleep(0.2)  # 답이 줄에 와 있게 한다
                    workers, sizes = beside._team._process, [(small,), (np.zeros(size, np.uint8),)]
                    answers: list = []
                    ask = threading.Thread(
                        target=lambda: answers.append(beside.share(size_of, sizes)), daemon=True
                    )
                    ask.start()
                    ask.join(10)
                    self.assertEqual(answers, [[1, size]])
                    self.assertIs(beside._team._process, workers)  # 죽어서 다시 켠 것이 아니다
                    self.assertTrue(beside._team.is_ready())

    def test_skin_is_the_same_to_the_last_digit(self):
        shape.use(Any().load(copy.deepcopy(T["standard poodle"])))
        side = [np.arange(a, b, 0.0035, np.float32) for a, b in ((0, 0.1), (-0.3, 0.3), (0, 0.45))]
        points = np.random.default_rng(0).uniform((-0.1, -0.3, 0), (0.1, 0.25, 0.45), (260_000, 3))
        points = points.astype(np.float32)
        shared = shape.Shared(shape.skin)
        np.testing.assert_array_equal(shared(points), shape.skin(points))
        np.testing.assert_array_equal(shape.grad(shared, points), shape.grad(shape.skin, points))
        np.testing.assert_array_equal(shape.field(shared, *side), shape.field(shape.skin, *side))

    def test_hairs_are_as_many_to_the_last_digit(self):
        """심을 털의 수가 끝자리만 달라도 그 뒤의 털이 모두 다른 자리에 난다"""
        shape.use(Any().load(copy.deepcopy(T["standard poodle"])))
        r = np.random.default_rng(0)
        at = r.uniform((-0.1, -0.3, 0), (0.1, 0.25, 0.45), (92_001, 1, 3))
        corners = (at + r.normal(0, 0.001, (len(at), 3, 3))).reshape(-1, 3).astype(np.float32)
        out = shape.nrm(r.normal(0, 1, corners.shape)).astype(np.float32)
        skin = dict(p=corners, n=out, i=np.arange(len(corners)).reshape(-1, 3))
        shared = coat.how_many(skin, 90_000)
        with mock.patch.object(beside, "ON", False):
            np.testing.assert_array_equal(shared, coat.how_many(skin, 90_000))

    def test_face_slopes_are_the_same_to_the_last_digit(self):
        values = copy.deepcopy(T["standard poodle"])
        head = fit_face.Head(Any().load(values), (0.01, 0.005, 0.01, 0.005))
        base = {**head.B.P, "cf": 1.0}
        keys = ["sw", "fw", "ny", "nz", "ns", "mw", "el", "ew", "eo", "cf"]
        size = {"f": 900.0, "w": 640, "h": 480, "sz": 60.0, "sp": 60.0, "nw": {"w": 30.0}}
        straight = np.r_[np.pi / 2, 0, 0, 0, 0.33, 0.7]
        photos, points = [], []
        for turn in (0.0, 0.2):
            eyes = [(1, np.r_[350.0, 230]), (-1, np.r_[290.0, 230])]
            photos.append({**size, "ev": eyes, "nose": np.r_[320.0 + 50 * turn, 270]})
            angle = np.linspace(0, 2 * np.pi, 90)
            points.append(np.c_[320 + 110 * np.cos(angle), 240 + 120 * np.sin(angle)])
        tries = fit_face._Tries(
            head,
            photos=photos,
            points=points,
            edge=[70, 90],
            cams=[straight, straight + np.r_[0, 0, 0.2, 0, 0, 0]],
            steps=[np.r_[0.1, 0.1, 0.1, 0.02, 0.02, 0.05]] * 2,
            base=base,
            keys=keys,
            usual=np.array([base[k] for k in keys]),
            spread=np.array([0.05 * abs(base[k]) + 1e-4 for k in keys]),
            sunk=1.0,
            mouths=[0, 2],
        )
        x = np.random.default_rng(0).normal(0, 0.3, len(keys) + 12)
        r, spot = tries.all(x)
        shared = tries.slopes(x, r, spot)
        with mock.patch.object(beside, "ON", False):
            np.testing.assert_array_equal(shared, tries.slopes(x, r, spot))
        self.assertTrue((np.abs(shared).max(0) > 0).all())


class _Here:
    """맡은 일을 바로 하는 가짜 옆 프로세스"""

    is_dead = False

    def ask(self, work, *args, answer=True):
        self.answer = None if self.is_dead else work(*args)

    def answer_to(self, number):
        if self.is_dead:
            raise beside.Failed
        return self.answer


class Look(unittest.TestCase):
    def setUp(self):
        self.eyes = _Here()
        self.enterContext(mock.patch.object(beside, "eyes", lambda: self.eyes))
        self.enterContext(mock.patch.dict(look._jobs, clear=True))
        see = lambda job, k: (job.read["name"], k, job.cut[k]())
        self.enterContext(mock.patch.object(paint, "look_alone", see))
        whole = lambda job, cams, B: ({k: one() for k, one in job.ahead.items()}, "점수")
        self.enterContext(mock.patch.object(paint, "look", whole))

    def dog(self, name):
        image = SimpleNamespace(width=640)
        found = {k: SimpleNamespace(points={}, image=image) for k in ("front", "left")}
        cut = {k: lambda k=k: f"{name}의 {k}" for k in found}
        job = SimpleNamespace(read={"name": name}, found=found, cut=cut, weight_kg=None, ahead=None)
        job.ahead = look.look_ahead(job)
        return job

    def look(self, job):
        return look.look(job, {}, SimpleNamespace(NOSE=None, NOSE_S=None))

    def test_photos_of_two_dogs_are_not_mixed(self):
        for name in ("콩이", "보리"):  # 앞의 강아지를 치운 자리에 다음 강아지가 들어온다
            seen = self.look(self.dog(name))[0]
            self.assertEqual(seen["left"], (name, "left", f"{name}의 left"))
            self.assertEqual(seen["front"], (name, "front", f"{name}의 front"))
        for n in range(9):
            self.look(self.dog(str(n)))
        self.assertLessEqual(len(look._jobs), look.KEEP)

    def test_photos_are_seen_here_when_the_other_process_dies(self):
        job = self.dog("콩이")
        self.eyes.is_dead = True
        with self.assertLogs(look.log, "WARNING"):
            self.assertEqual(self.look(job)[0]["left"][0], "콩이")

    def test_cells_are_matched_where_the_photos_were_seen(self):
        """칸마다의 점수는 커서 옆 프로세스에 두고, 짝도 거기서 찾는다. 거기가 죽으면 사진부터 여기서 다시 본다"""
        body, asked = ("털", "방향", "부위"), []
        match = lambda cams, seen, *what: (asked.append(what), seen[-1])[1]
        self.enterContext(mock.patch.object(paint, "match_cells", match))
        job, B = self.dog("콩이"), SimpleNamespace(NOSE=None, NOSE_S=None)
        seen = self.look(job)
        self.assertIsNone(seen[-1])
        self.assertEqual(look.match_cells(job, {}, B, seen, *body), "점수")
        self.eyes.is_dead = True
        with self.assertLogs(look.log, "WARNING"):
            self.assertEqual(look.match_cells(job, {}, B, seen, *body), "점수")
        self.assertEqual(asked, [body, body])


if __name__ == "__main__":
    unittest.main()
