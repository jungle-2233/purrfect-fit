"""여러 마리를 함께 만들기(helper.py). AI는 부르지 않는다."""

import functools
import os
import sys
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))  # 옆에 켜는 프로세스도 이 파일을 찾는다

from dog_maker import maker
from dog_maker.helper import Helper, serve
from dog_maker.stopping import Stopped, check


def fake_dog(photos: dict, on_step, weight_of) -> bytes:
    """photos["do"]가 시키는 대로 한다"""
    on_step("read")
    match photos["do"]:
        case "no dog":
            raise maker.NoDog
        case "die":
            os._exit(1)
        case "wait for weight":
            while weight_of() is None:
                time.sleep(0.01)
        case "wait until stopped":
            while True:
                check()
                time.sleep(0.01)
    return f"{photos['do']} {weight_of()} {os.getpid()}".encode()


fake_run = functools.partial(serve, make_dog=fake_dog)


class HelperTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.helper = Helper(fake_run)
        cls.helper.get_ready()

    def make(self, do: str, weight_of=lambda: 4.2, must_stop=lambda: False) -> list[str]:
        steps = []
        data = self.helper.make({"do": do}, steps.append, weight_of, must_stop)
        self.assertEqual(steps, ["read"])
        return data.decode().split()

    def test_dog_is_made_in_another_process(self):
        _, weight, process = self.make("dog")
        self.assertEqual(weight, "4.2")
        self.assertNotEqual(process, str(os.getpid()))

    def test_weight_that_comes_later_is_told(self):
        weights = iter([None, None])
        self.assertEqual(self.make("wait for weight", lambda: next(weights, 5.0))[-2], "5.0")

    def test_dog_nobody_wants_is_stopped_and_the_next_one_is_made(self):
        with self.assertRaises(Stopped):
            self.make("wait until stopped", must_stop=lambda: True)
        self.assertEqual(self.make("dog")[0], "dog")

    def test_photo_without_a_dog_is_told(self):
        with self.assertRaises(maker.NoDog):
            self.make("no dog")

    def test_dead_process_is_started_again(self):
        with self.assertRaises((EOFError, OSError)):
            self.make("die")
        self.assertEqual(self.make("dog")[0], "dog")


if __name__ == "__main__":
    unittest.main()
