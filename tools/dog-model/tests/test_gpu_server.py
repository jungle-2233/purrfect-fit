"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

지금 서버와 GPU 서버를 둘 다 띄우고, GPU 서버가 켜지고 꺼질 때 강아지가 빠짐없이 만들어지는지 본다.
AI와 GPU는 쓰지 않는다. 같은 server.py를 두 번 불러와 서로 다른 서버로 쓴다.
"""

import asyncio
import importlib.util
import json
import sys
import tempfile
import threading
import time
import unittest
import uuid
from pathlib import Path
from unittest import mock
from urllib import error, request

import uvicorn

from dog_look import gpu
from dog_maker import gpu_server, maker, server
from dog_maker.gpu_server import GpuServers
from test_maker import MY_SCREEN, OTHER_SCREEN, json_of, photo


def _load_twin():
    spec = importlib.util.spec_from_file_location("dog_maker.server_twin", server.__file__)
    twin = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = twin
    spec.loader.exec_module(twin)
    twin.app.router.lifespan_context = None  # AI를 불러오지 않는다
    return twin


far = _load_twin()  # GPU 서버


class TwoServers(unittest.TestCase):
    def setUp(self):
        for one in (server, far):
            folder = tempfile.TemporaryDirectory()
            self.addCleanup(folder.cleanup)
            self.enterContext(mock.patch.object(one, "FOLDER", Path(folder.name)))
            self.enterContext(mock.patch.dict(one.jobs, clear=True))
            one.waiting.clear()
        far.is_ready.set()
        far.is_broken = False
        self.enterContext(mock.patch.multiple(gpu_server, SHORT=1, LONG=2))
        self.turn_on()
        servers = GpuServers(
            f"http://127.0.0.1:{self.port}",
            server.VERSION,
            server._take_back,
            server._keep,
            server._hand_over,
        )
        (self.gpu,) = servers.all
        self.enterContext(mock.patch.object(server, "gpu", servers))
        with self.assertLogs("uvicorn.error", "INFO"):
            self.gpu.check()
        self.assertTrue(self.gpu.is_up)

    def turn_on(self, port: int = 0):
        config = uvicorn.Config(far.app, port=port, log_config=None, lifespan="off")
        self.http = uvicorn.Server(config)
        self.thread = threading.Thread(target=self.http.run, daemon=True)
        self.thread.start()
        while not self.http.started:
            time.sleep(0.01)
        self.port = self.http.servers[0].sockets[0].getsockname()[1]
        self.addCleanup(self.turn_off)

    def turn_off(self):
        self.http.should_exit = True
        self.thread.join(5)

    def ask(self, weight_kg=None, color="tan", **more) -> str:
        body = {"images": [{"angle": "front", "imageUrl": photo(color)}], "weightKg": weight_kg}
        answer = server.start(server.DogRequest.model_validate(body | more))
        self.assertEqual(answer.status_code, 202)
        return json_of(answer)["id"]

    def work(self, one, make=lambda photos, on_step, weight: b"dog") -> list[str]:
        with mock.patch.object(maker, "make_dog", make):
            job = one._next()
            one.work_on(job)
        return job.ids

    def status(self, dog_id: str) -> dict:
        return json_of(server.status(uuid.UUID(dog_id)))

    def lose(self):
        """GPU 서버가 꺼진 것을 알아챌 때까지 살핀다"""
        self.turn_off()
        with self.assertLogs("uvicorn.error", "WARNING"):
            for _ in range(gpu_server.MAX_MISSES):
                self.gpu.check()
                self.gpu.follow()
        self.assertFalse(self.gpu.is_up)

    def test_gpu_server_makes_it_and_the_file_is_brought_here(self):
        dog_id = self.ask(4.2)
        self.assertEqual((len(server.waiting), len(far.waiting)), (0, 1))
        self.assertEqual(self.status(dog_id)["status"], "waiting")
        self.work(far)
        self.gpu.follow()
        self.assertEqual(self.status(dog_id)["status"], "done")
        self.turn_off()  # S3에 못 올리고 꺼져도 파일은 여기 있다
        self.assertEqual(server._file(dog_id).read_bytes(), b"dog")
        self.assertEqual(self.gpu._away, {})

    def test_everything_is_made_here_when_the_gpu_server_goes_away(self):
        saved, early = self.ask(4.2), self.ask(color="black", draftId=MY_SCREEN, isEarly=True)
        making = threading.Event()
        end = threading.Event()

        def make(photos, on_step, weight):
            on_step("face")
            making.set()
            end.wait(20)
            return b"late"

        working = threading.Thread(target=self.work, args=(far, make))
        working.start()
        making.wait(5)
        self.gpu.follow()
        self.assertEqual(self.status(saved)["step"], "face")
        self.lose()
        self.assertEqual(self.status(saved)["status"], "waiting")  # 화면은 계속 기다리면 된다
        self.assertEqual([job.ids for job in server.waiting], [[saved], [early]])
        self.assertEqual([job.is_early for job in server.waiting], [False, True])
        self.assertEqual(self.work(server), [saved])
        self.assertEqual(self.status(saved)["status"], "done")
        self.gpu.follow()
        self.assertEqual(len(server.waiting), 1)  # 두 번 옮기지 않는다
        end.set()
        working.join()

    def test_user_who_asks_when_it_is_just_gone_is_not_refused(self):
        self.turn_off()
        dog_id = self.ask(4.2)  # 아직 켜져 있는 줄 안다
        self.assertEqual([job.ids for job in server.waiting], [[dog_id]])

    def test_moved_dogs_are_taken_even_if_the_line_is_long(self):
        ids = [self.ask(3.0, (i * 20, 0, 0)) for i in range(12)]
        with mock.patch.object(self.gpu, "is_up", False):
            here = [self.ask(3.0, (0, i * 20, 9)) for i in range(12)]
        self.lose()
        self.assertEqual([job.ids[0] for job in server.waiting], here + ids)

    def test_weight_that_changed_there_is_made_once_here(self):
        self.ask(draftId=MY_SCREEN, isEarly=True)
        self.ask(4.2, draftId=MY_SCREEN, isEarly=True)
        last = self.ask(5.0)
        self.assertEqual([job.weight_kg for job in far.waiting], [5.0])
        self.lose()
        self.assertEqual([job.weight_kg for job in server.waiting], [5.0])
        self.assertIn(last, server.waiting[0].ids)

    def test_dog_being_made_here_stays_here_when_the_gpu_server_comes(self):
        with mock.patch.object(self.gpu, "is_up", False):
            self.ask(draftId=MY_SCREEN, isEarly=True)
        self.ask(4.2)
        self.assertEqual(far.waiting, [])
        self.assertEqual([job.weight_kg for job in server.waiting], [4.2])

    def test_dogs_waiting_here_go_there_when_the_gpu_server_comes(self):
        with mock.patch.object(self.gpu, "is_up", False):
            ids = [self.ask(4.2, color) for color in ("tan", "black", "white")]
            self.ask(color="gray", draftId=MY_SCREEN, isEarly=True)
        making = server._next()  # 이미 만들고 있는 것은 여기서 끝까지 만든다
        server._hand_over()
        self.assertEqual((making.ids, server.waiting), ([ids[0]], []))
        self.assertEqual([job.ids for job in far.waiting[:2]], [[ids[1]], [ids[2]]])
        self.assertEqual(far.waiting[2].drafts, {MY_SCREEN})
        for dog_id in ids[1:]:
            self.assertEqual(self.status(dog_id)["status"], "waiting")
        self.assertNotIn(ids[1], server.jobs)

    def test_early_dog_that_is_refused_there_is_not_started_here(self):
        for i in range(server.MAX_EARLY):
            self.ask(color=(i * 20, 0, 0), draftId=f"{i:032x}", isEarly=True)
        body = {"images": [{"angle": "front", "imageUrl": photo("white")}]}
        more = {"draftId": MY_SCREEN, "isEarly": True}
        answer = server.start(server.DogRequest.model_validate(body | more))
        self.assertEqual((answer.status_code, server.waiting), (503, []))
        self.ask(color="white")  # 저장하면 줄이 길어도 받는다
        self.assertEqual(server.waiting, [])

    def test_dogs_stay_in_line_here_when_they_could_not_be_handed_over(self):
        with mock.patch.object(self.gpu, "is_up", False):
            ids = [self.ask(4.2, color) for color in ("tan", "black")]
        self.turn_off()
        server._hand_over()
        self.assertEqual([job.ids for job in server.waiting], [[one] for one in ids])

    def test_people_who_wait_go_there_even_if_early_dogs_are_refused(self):
        with mock.patch.object(self.gpu, "is_up", False):
            early = self.ask(color="gray", draftId=MY_SCREEN, isEarly=True)
            ids = [self.ask(4.2, (i * 40, 0, 0)) for i in range(5)]
        with mock.patch.object(far, "MAX_EARLY", 0):
            self.gpu.check()
        self.assertEqual([job.ids for job in far.waiting], [[one] for one in ids])
        self.assertEqual([job.ids for job in server.waiting], [[early]])
        self.gpu.check()  # 자리가 나면 나머지도 넘어간다
        self.assertEqual((server.waiting, len(far.waiting)), ([], 6))

    def test_people_refused_by_a_full_line_go_there_when_there_is_room(self):
        with mock.patch.object(far, "MAX_WAITING", 2):
            ids = [self.ask(4.2, (i * 40, 0, 0)) for i in range(4)]
            self.assertEqual([job.ids for job in server.waiting], [[ids[2]], [ids[3]]])
            self.gpu.check()
            self.assertEqual(len(server.waiting), 2)
            self.work(far)
            self.gpu.check()
        self.assertEqual([job.ids for job in server.waiting], [[ids[3]]])

    def test_dog_the_gpu_server_cannot_make_is_not_sent_back_there(self):
        def broken(photos, on_step, weight):
            raise RuntimeError

        with self.assertLogs("uvicorn.error"):
            dog_id = self.ask(4.2)
            self.work(far, broken)
            self.gpu.follow()
        self.gpu.check()
        self.assertEqual((far.waiting, server.waiting[0].ids), ([], [dog_id]))
        self.assertEqual(self.work(server), [dog_id])

    def test_new_photos_go_there_and_the_old_ones_here_are_dropped(self):
        with mock.patch.object(self.gpu, "is_up", False):
            self.ask(draftId=MY_SCREEN, isEarly=True)
        self.ask(color="black", draftId=MY_SCREEN, isEarly=True)
        self.assertEqual((len(server.waiting), len(far.waiting)), (0, 1))
        server.leave_draft(uuid.UUID(MY_SCREEN))
        self.assertEqual((len(far.waiting), self.gpu._away), (0, {}))

    def test_same_dog_on_two_screens_is_kept_until_both_leave(self):
        for screen in (MY_SCREEN, OTHER_SCREEN):
            self.ask(draftId=screen, isEarly=True)
        server.leave_draft(uuid.UUID(MY_SCREEN))
        self.lose()
        self.assertEqual(server.waiting[0].drafts, {OTHER_SCREEN})

    def test_failure_there_is_tried_again_here_but_no_dog_is_an_answer(self):
        def broken(photos, on_step, weight):
            raise RuntimeError("CUDA out of memory")

        def no_dog(photos, on_step, weight):
            raise maker.NoDog

        with self.assertLogs("uvicorn.error"):
            dog_id = self.ask(4.2)
            self.work(far, broken)
            self.gpu.follow()
        self.assertTrue(self.gpu.is_up)
        self.assertEqual([job.ids for job in server.waiting], [[dog_id]])
        none = self.ask(4.2, "black")
        self.work(far, no_dog)
        self.gpu.follow()
        self.assertEqual(self.status(none)["failureReason"], "no_dog")
        self.assertEqual(len(server.waiting), 1)

    def test_broken_gpu_server_rests(self):
        def broken(photos, on_step, weight):
            raise RuntimeError

        with self.assertLogs("uvicorn.error"):
            for color in ("tan", "black"):
                self.ask(4.2, color)
                self.work(far, broken)
                self.gpu.follow()
            self.gpu.check()
        self.assertFalse(self.gpu.is_up)
        self.assertEqual(len(server.waiting), 2)
        later = time.time() + gpu_server.REST + 1
        with mock.patch.object(time, "time", return_value=later), self.assertLogs("uvicorn.error"):
            self.gpu.check()
        self.assertTrue(self.gpu.is_up)

    def test_dog_that_does_not_move_on_is_made_here(self):
        dog_id = self.ask(4.2)
        far._next()  # 만들기 시작하고 멈춘다
        self.gpu.follow()
        later = time.time() + gpu_server.STUCK + 1
        with mock.patch.object(time, "time", return_value=later), self.assertLogs("uvicorn.error"):
            self.gpu.follow()
        self.assertEqual([job.ids for job in server.waiting], [[dog_id]])

    def test_it_is_not_used_while_loading_or_with_other_code(self):
        far.is_ready.clear()
        with self.assertLogs("uvicorn.error", "WARNING"):
            self.gpu.check()
        self.assertFalse(self.gpu.is_up)
        far.is_ready.set()
        with mock.patch.object(far, "VERSION", server.VERSION - 1):
            self.gpu.check()
        self.assertFalse(self.gpu.is_up)

    def test_saved_dog_forgotten_by_a_restart_is_made_here(self):
        saved = self.ask(4.2)
        self.ask(color="black", draftId=MY_SCREEN, isEarly=True)
        far.jobs.clear()
        with self.assertLogs("uvicorn.error", "WARNING"):
            self.gpu.follow()
        self.assertEqual([job.ids for job in server.waiting], [[saved]])

    def test_this_server_restarted_while_the_other_one_makes(self):
        dog_id = self.ask(4.2)
        self.gpu._away.clear()
        self.assertEqual(self.status(dog_id)["status"], "working")
        self.work(far)
        self.gpu.follow()
        self.assertEqual(self.status(dog_id)["status"], "done")
        self.assertEqual(self.status(uuid.uuid4().hex), {"failureReason": "unknown"})

    def test_photo_reading_is_passed_on_or_done_here(self):
        body = server.LookRequest.model_validate(
            {"images": [{"angle": "front", "imageUrl": photo()}]}
        )
        with mock.patch.object(far, "look", return_value=far.JSONResponse({"kind": "shiba"})):
            self.assertEqual(json_of(asyncio.run(server.look_when_ready(body)))["kind"], "shiba")
        here = server.JSONResponse({"kind": "pug"})
        self.enterContext(mock.patch.object(server.is_ready, "wait"))
        with mock.patch.object(server, "look", return_value=here):
            with mock.patch.object(far, "look", return_value=far._fail(500, "error")):
                self.assertEqual(json_of(asyncio.run(server.look_when_ready(body)))["kind"], "pug")
            # GPU 서버가 바쁘다고 하면 더 느린 여기서 읽지 않는다
            with mock.patch.object(far, "look", return_value=far._fail(503, "busy")):
                self.assertEqual(asyncio.run(server.look_when_ready(body)).status_code, 503)
            self.turn_off()
            self.assertEqual(json_of(asyncio.run(server.look_when_ready(body)))["kind"], "pug")

    def test_watching_goes_on_after_an_unexpected_error(self):
        turns = []

        def follow():
            turns.append(1)
            if len(turns) > 2:
                raise SystemExit  # 시험을 끝낸다
            raise KeyError

        with (
            mock.patch.object(self.gpu, "follow", follow),
            mock.patch.object(gpu_server, "ASK_EVERY", 0),
            self.assertLogs("uvicorn.error", "ERROR"),
            self.assertRaises(SystemExit),
        ):
            self.gpu.watch()
        self.assertEqual(len(turns), 3)


class Crowd(unittest.TestCase):
    """여러 명이 한꺼번에 만들 때"""

    def servers(self, count: int) -> GpuServers:
        self.moved = []
        urls = ", ".join(f"http://gpu{i}:8200/" for i in range(count))
        made = GpuServers(urls, server.VERSION, self.move, lambda *_: None)
        self.sent = {one: [] for one in made.all}
        for one in made.all:
            one.is_up = True

            def ask(method, path, body=None, wait=0, one=one):
                if path != "/dogs":
                    return 200, b"{}", ""
                self.sent[one].append(body["name"])
                return 202, json.dumps({"id": body["name"]}).encode(), ""

            self.enterContext(mock.patch.object(one, "_ask", ask))
        return made

    def move(self, body: dict, is_bad: bool):
        self.moved.append(body)

    def body(self, name: str, draft: str | None = None, photo: str | None = None) -> dict:
        images = [{"angle": "front", "imageUrl": photo or name}]
        return {"name": name, "images": images, "draftId": draft, "isEarly": draft is not None}

    def test_dogs_are_spread_over_the_servers_that_are_on(self):
        gpus = self.servers(3)
        self.assertEqual([one._url for one in gpus.all], [f"http://gpu{i}:8200" for i in range(3)])
        gpus.all[1].is_up = False
        gpus.all[2]._makers = 2
        for i in range(9):
            self.assertTrue(gpus.make(str(i), self.body(str(i))))
        self.assertEqual([len(self.sent[one]) for one in gpus.all], [3, 0, 6])

    def test_weight_goes_to_the_server_that_already_makes_the_dog(self):
        gpus = self.servers(2)
        gpus.make("a", self.body("a", "me", "photo"))
        gpus.make("b", self.body("b", "you"))
        gpus.make("a2", self.body("a2", "me", "photo"))
        gpus.make("a3", self.body("a3", None, "photo"))
        self.assertEqual(self.sent[gpus.all[0]], ["a", "a2", "a3"])

    def test_other_servers_take_over_from_the_one_that_went_away(self):
        gpus = self.servers(3)
        for i in range(6):
            gpus.make(str(i), self.body(str(i)))
        gone = gpus.all[0]
        gone.is_up = False
        with self.assertLogs("uvicorn.error", "WARNING"):
            gone.follow()
        self.assertEqual([one.load for one in gpus.all], [0, 3, 3])
        self.assertEqual(self.moved, [])
        for one in gpus.all[1:]:
            one.is_up = False
            with self.assertLogs("uvicorn.error", "WARNING"):
                one.follow()
        self.assertEqual(sorted(body["name"] for body in self.moved), list("012345"))

    def test_bad_dog_is_not_passed_between_gpu_servers(self):
        gpus = self.servers(2)
        gpus.make("a", self.body("a"))
        gone = gpus.all[0]
        failed = 200, b'{"status": "failed", "failureReason": "error"}', ""
        with (
            mock.patch.object(gone, "_ask", return_value=failed),
            self.assertLogs("uvicorn.error", "WARNING"),
        ):
            gone.follow()
        self.assertEqual([body["name"] for body in self.moved], ["a"])
        self.assertEqual(self.sent[gpus.all[1]], [])

    def test_late_answer_is_busy_not_gone(self):
        (one,) = self.servers(1).all
        late = GpuServers.__new__(type(one))
        late.__dict__ |= one.__dict__
        del late.__dict__["_ask"]
        with mock.patch.object(gpu_server, "_open", side_effect=TimeoutError):
            for _ in range(gpu_server.MAX_MISSES + 1):
                self.assertEqual(late.pass_on("/look", {}, time.time())[0], 503)
            self.assertTrue(late.is_up)
            with self.assertLogs("uvicorn.error", "WARNING"):
                for _ in range(gpu_server.MAX_MISSES):
                    late.check()
        self.assertFalse(late.is_up)

    def test_line_is_told_and_nobody_is_refused(self):
        self.enterContext(mock.patch.dict(server.jobs, clear=True))
        self.enterContext(mock.patch.object(server, "waiting", []))
        self.enterContext(mock.patch.object(server, "makers", {0, 1}))
        self.enterContext(mock.patch.object(server, "paces", [10.0]))
        self.enterContext(mock.patch.object(server, "FOLDER", Path(tempfile.mkdtemp())))
        ids = []
        for i in range(90):
            images = [{"angle": "front", "imageUrl": photo((i % 10 * 25, i // 10 * 28, 0))}]
            answer = server.start(server.DogRequest.model_validate({"images": images}))
            self.assertEqual(answer.status_code, 202)
            ids.append(json_of(answer)["id"])
        last = json_of(server.status(uuid.UUID(ids[-1])))
        self.assertEqual((last["ahead"], last["waitSeconds"]), (89, 460))
        server._next()
        self.assertNotIn("ahead", json_of(server.status(uuid.UUID(ids[0]))))
        self.assertEqual(json_of(server.status(uuid.UUID(ids[1])))["ahead"], 0)


class Limits(unittest.TestCase):
    """메모리와 자리. AI 없이 server.py만 본다"""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(mock.patch.object(server, "FOLDER", Path(folder.name)))
        self.enterContext(mock.patch.dict(server.jobs, clear=True))
        self.enterContext(mock.patch.object(server, "waiting", []))

    def ask(self, number: int, sender: str | None = None, **more) -> int:
        images = [{"angle": "front", "imageUrl": photo((number % 10 * 25, number // 10 * 12, 0))}]
        body = server.DogRequest.model_validate({"images": images} | more)
        return server.start(body, sender).status_code

    def test_one_address_leaves_room_for_others(self):
        with mock.patch.object(server, "MAX_WAITING", 8):
            answers = [self.ask(i, "1.1.1.1") for i in range(7)]
            self.assertEqual(answers, [202] * 6 + [503])
            self.assertEqual(self.ask(0, "1.1.1.1"), 202)  # 이미 줄에 있는 강아지다
            self.assertEqual(self.ask(0, "1.1.1.1", weightKg=4.2), 202)
            self.assertEqual(self.ask(8, "9.9.9.9, 2.2.2.2"), 202)
            self.assertEqual(server.waiting[-1].body["sender"], "2.2.2.2")

    def test_ninety_people_on_the_same_wifi_are_all_taken(self):
        self.assertEqual({self.ask(i, "1.1.1.1") for i in range(90)}, {202})
        real = 90 * 3_000_000  # 사진 다섯 장이 큰 편일 때
        self.assertLess(real, server.MAX_HELD * server.ONE_SHARE)

    def test_photos_that_are_held_have_a_limit(self):
        size = server._size_of([{"images": [{"imageUrl": photo((0, 0, 0))}]}])
        with mock.patch.object(server, "MAX_HELD", size * 4.5):
            self.assertEqual([self.ask(i) for i in range(5)], [202] * 4 + [503])
            self.assertEqual(self.ask(1, "1.1.1.1"), 202)
            server._next()  # 만들기 시작해도 다 만들 때까지는 들고 있다
            self.assertEqual(self.ask(5), 503)
            server._forget(server.waiting.pop())
            self.assertEqual(self.ask(5), 202)

    def test_reading_that_does_not_get_a_turn_is_busy(self):
        def slow(_):
            time.sleep(0.3)
            return server.JSONResponse({})

        images = {"images": [{"angle": "front", "imageUrl": photo()}]}
        body = server.LookRequest.model_validate(images)

        async def ask_four():
            work = (server._read("/look", body, slow) for _ in range(4))
            return [answer.status_code for answer in await asyncio.gather(*work)]

        with (
            mock.patch.dict(server.READ_WAIT, {"/look": 0.1}),
            mock.patch.dict(server.READING, {"/look": server.CapacityLimiter(2)}),
        ):
            self.assertEqual(asyncio.run(ask_four()), [200, 200, 503, 503])

    def test_too_many_photos_at_once_are_not_put_in_memory(self):
        config = uvicorn.Config(server.app, port=0, log_config=None, lifespan="off")
        http = uvicorn.Server(config)
        thread = threading.Thread(target=http.run, daemon=True)
        thread.start()
        while not http.started:
            time.sleep(0.01)
        url = f"http://127.0.0.1:{http.servers[0].sockets[0].getsockname()[1]}"

        def post(path: str, sender: str = "2.2.2.2") -> int:
            body = json.dumps({"images": [], "more": "a" * 3_000_000}).encode()
            more = {"Content-Type": "application/json", "X-Forwarded-For": sender}
            ask = request.Request(url + path, body, more)
            try:
                return request.urlopen(ask, timeout=5).status
            except error.HTTPError as refused:
                with refused:
                    return refused.code

        full = [("read", None, server.MAX_TAKING - 1000)]
        with mock.patch.object(server, "taking", full.copy()):
            self.assertEqual(post("/look"), 503)
            self.assertEqual(post("/dogs"), 422)  # 만들어 달라는 부탁은 막지 않는다
            self.assertEqual(server.taking, full)
        # 한 주소가 자리를 붙잡아도 다른 주소의 사진은 받는다. 주소는 Caddy가 적은 마지막 것만 믿는다
        held = [("make", "1.1.1.1", int(server.MAX_TAKING * server.ONE_SHARE))]
        with mock.patch.object(server, "taking", held.copy()):
            self.assertEqual(post("/dogs", "1.1.1.1"), 503)
            self.assertEqual(post("/dogs", "2.2.2.2, 1.1.1.1"), 503)
            self.assertEqual(post("/dogs"), 422)
            self.assertEqual(server.taking, held)
        http.should_exit = True
        thread.join(5)


class Alone(unittest.TestCase):
    def test_nothing_is_asked_when_no_gpu_server_is_set(self):
        self.assertIsNone(server.gpu)
        self.assertFalse(asyncio.run(server.health())["isGpuServerUsed"])

    def test_health_tells_when_ai_did_not_load(self):
        """GPU 서버의 update.sh가 이것을 보고 컨테이너를 새로 만든다"""
        self.assertFalse(asyncio.run(server.health())["isBroken"])
        with mock.patch.object(server, "is_broken", True):
            self.assertTrue(asyncio.run(server.health())["isBroken"])
            self.assertFalse(asyncio.run(server.health())["isReady"])

    def test_answer_comes_back_to_the_cpu(self):
        one = mock.Mock(spec=["to"])
        there = mock.Mock(spec=["cpu"])
        one.to.return_value = there
        answer = gpu.run(lambda x: (x, x), one)
        one.to.assert_called_once_with(gpu.DEVICE)
        self.assertEqual(answer, (there.cpu(), there.cpu()))

    def test_both_servers_install_the_same_versions(self):
        """버전이 다르면 어디서 만들었는지에 따라 모습이 달라질 수 있다"""
        here = Path(__file__).parents[1]

        def versions(file):
            lines = (here / file).read_text(encoding="utf-8").splitlines()
            packages = [line.split(" ;")[0].replace("+cpu", "") for line in lines if "==" in line]
            return dict(package.split("==") for package in packages)

        cpu, gpu_ = versions("requirements.txt"), versions("gpu/requirements.txt")
        self.assertEqual({k: v for k, v in cpu.items() if k in gpu_ and gpu_[k] != v}, {})
        self.assertEqual(cpu.keys() - gpu_.keys(), {"colorama"})  # 윈도우에서만 쓴다
        self.assertNotIn("+", " ".join(gpu_.values()))


if __name__ == "__main__":
    unittest.main()
