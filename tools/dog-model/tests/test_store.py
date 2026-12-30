"""실행: tools/dog-model 폴더에서 uv run --no-project python -m unittest discover tests

진짜 S3 없이, 메모리에 파일을 두는 가짜 S3로 저장과 불러오기의 순서만 확인한다.
"""

import base64
import hashlib
import io
import json
import os
import tempfile
import threading
import time
import unittest
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest import mock

from botocore.exceptions import ClientError, EndpointConnectionError
from PIL import Image

from dog_maker import maker, server, store

DAY = 24 * 3600


def photo() -> str:
    buffer = io.BytesIO()
    Image.new("RGB", (64, 64), "tan").save(buffer, "JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()


class FakeS3:
    def __init__(self):
        self.files = {}
        self.missing = 404  # 목록 보기 권한이 없으면 403
        self.denied = set()
        self.is_down = False
        self.calls = []

    def _answer(self, work: str, key: str) -> None:
        self.calls.append((work, key))
        if self.is_down:
            raise EndpointConnectionError(endpoint_url="s3")
        if work in self.denied:
            self._fail(403)

    def _fail(self, status: int):
        raise ClientError({"ResponseMetadata": {"HTTPStatusCode": status}}, "work")

    def _find(self, work: str, key: str) -> dict:
        self._answer(work, key)
        if key not in self.files:
            self._fail(self.missing)
        return self.files[key]

    def put_object(self, Bucket, Key, Body, ContentType, ChecksumAlgorithm, ChecksumSHA256):  # noqa: N803
        self._answer("put_object", Key)
        assert ChecksumSHA256 == base64.b64encode(hashlib.sha256(Body).digest()).decode()  # noqa: S101
        self.files[Key] = {
            "data": Body,
            "ChecksumSHA256": ChecksumSHA256,
            "LastModified": datetime.now(UTC),
        }
        return {}

    def get_object(self, Bucket, Key):  # noqa: N803
        return {"Body": io.BytesIO(self._find("get_object", Key)["data"])}

    def head_object(self, Bucket, Key, ChecksumMode=None):  # noqa: N803
        return self._find("head_object", Key)

    def copy_object(self, Bucket, Key, CopySource, **more):  # noqa: N803
        self._find("copy_object", CopySource["Key"])["LastModified"] = datetime.now(UTC)
        return {}

    def dogs(self) -> dict[str, bytes]:
        return {key: file["data"] for key, file in self.files.items() if key.endswith(".bin")}


class Store(unittest.TestCase):
    def setUp(self):
        self.s3 = FakeS3()
        self.enterContext(mock.patch.object(store, "BUCKET", "bucket"))
        self.enterContext(mock.patch.object(store, "_s3", lambda: self.s3))
        self.enterContext(mock.patch.dict(store._checked, clear=True))
        self.enterContext(mock.patch.object(store, "_rest_until", 0.0))
        self.enterContext(mock.patch.dict(server.jobs, clear=True))
        server.waiting.clear()
        self.new_folder()

    def new_folder(self) -> None:
        """비어 있는 다른 서버로 옮긴 것과 같다"""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.enterContext(mock.patch.object(server, "FOLDER", Path(folder.name)))
        server.jobs.clear()
        store._checked.clear()

    def ask(self, weight_kg: float | None = None) -> str:
        body = {"images": [{"angle": "front", "imageUrl": photo()}], "weightKg": weight_kg}
        answer = server.start(server.DogRequest.model_validate(body))
        self.assertEqual(answer.status_code, 202)
        return self.json(answer)["id"]

    def json(self, answer) -> dict:
        return json.loads(answer.body)

    def status(self, dog_id: str) -> str | None:
        return self.json(server.status(uuid.UUID(dog_id))).get("status")

    def work_once(self, make=lambda photos, on_step, weight: b"dog") -> None:
        with mock.patch.object(maker, "make_dog", make):
            server.work_on(server._next())

    def settle(self) -> None:
        """뒤에서 하는 일이 끝날 때까지 기다린다"""
        end = time.time() + 5
        while store._checking and time.time() < end:
            time.sleep(0.01)
        self.assertFalse(store._checking)

    def test_dog_is_done_only_after_it_is_in_s3(self):
        dog_id = self.ask()
        seen = []
        put = self.s3.put_object

        def slow(**more):
            seen.append(self.status(dog_id))
            put(**more)
            seen.append(self.status(dog_id))
            return {}

        with mock.patch.object(self.s3, "put_object", slow):
            self.work_once()
        self.assertEqual(seen, ["working", "working"])
        self.assertEqual(self.status(dog_id), "done")
        self.assertEqual(self.s3.dogs(), {f"dogs/v{server.VERSION}-{dog_id}.bin": b"dog"})

    def test_weight_that_comes_while_uploading_is_not_lost(self):
        self.ask()
        put, later = self.s3.put_object, []

        def slow(**more):
            if not later:
                later.append("")
                later[0] = self.ask(4.2)
            return put(**more)

        with mock.patch.object(self.s3, "put_object", slow):
            self.work_once(lambda photos, on_step, weight_of: f"dog {weight_of()}".encode())
        self.assertEqual(self.status(later[0]), "done")
        self.assertEqual(server._file(later[0]).read_bytes(), b"dog 4.2")
        self.assertEqual(set(self.s3.dogs().values()), {b"dog 4.2"})

    def test_another_server_shows_the_dog_without_making_it_again(self):
        dog_id = self.ask()
        self.work_once()
        self.new_folder()
        self.assertEqual(self.status(dog_id), "done")
        self.new_folder()
        self.assertEqual(server.dog_bin(uuid.UUID(dog_id)).status_code, 200)
        self.new_folder()
        self.assertEqual(self.ask(), dog_id)
        self.assertEqual(server.waiting, [])

    def test_dog_made_the_old_way_is_shown_from_s3(self):
        old = self.ask()
        self.work_once()
        self.new_folder()
        with mock.patch.object(server, "VERSION", server.VERSION + 1):
            self.assertEqual(self.status(old), "old")
            self.assertEqual(Path(server.dog_bin(uuid.UUID(old)).path).read_bytes(), b"dog")

    def test_missing_file_is_unknown_for_both_404_and_403(self):
        for status in (404, 403):
            with self.subTest(status):
                self.s3.missing = status
                self.assertEqual(server.status(uuid.uuid4()).status_code, 404)
                self.assertEqual(server.dog_bin(uuid.uuid4()).status_code, 404)

    def test_log_tells_a_missing_right_from_a_missing_file(self):
        with self.assertLogs("uvicorn.error", "INFO") as logs:
            self.assertTrue(store.check_rights())
            self.s3.missing = 403
            self.assertTrue(store.check_rights())
            self.s3.denied = {"get_object"}
            self.assertFalse(store.check_rights())
            self.s3.denied = {"put_object"}
            self.assertFalse(store.check_rights())
        text = [line for line in logs.output if "S3 확인" in line]
        self.assertEqual(len(text), 4)
        for line, words in zip(
            text, ("모두 있음", "ListBucket", "GetObject", "쓰지 못함"), strict=True
        ):
            self.assertIn(words, line)

    def test_dog_is_made_and_shown_when_s3_is_down_and_sent_later(self):
        self.s3.is_down = True
        with self.assertLogs("uvicorn.error", "WARNING"):
            dog_id = self.ask()
            self.work_once()
        self.assertEqual(self.status(dog_id), "done")
        calls = len(self.s3.calls)
        self.assertEqual(server.status(uuid.uuid4()).status_code, 404)
        self.assertEqual(len(self.s3.calls), calls)  # 쉬는 동안에는 다시 묻지 않는다
        self.settle()
        self.s3.is_down, store._rest_until = False, 0.0
        store.send_all(server.FOLDER)
        self.assertEqual(list(self.s3.dogs().values()), [b"dog"])

    def test_slow_s3_does_not_keep_people_waiting(self):
        go = threading.Event()
        self.addCleanup(go.set)
        dog_id = self.ask()
        slow = mock.patch.object(self.s3, "put_object", lambda **more: go.wait(5))
        with slow, mock.patch.object(store, "SAVE_SECONDS", 0.05):
            with self.assertLogs("uvicorn.error", "WARNING"):
                self.work_once()
            self.assertEqual(self.status(dog_id), "done")
            go.set()
            self.settle()

    def test_files_made_before_s3_are_copied_and_compared(self):
        names = [f"v{version}-{uuid.uuid4().hex}.bin" for version in (3, 7, 8)]
        for name in names:
            (server.FOLDER / name).write_bytes(name.encode())
        (server.FOLDER / "old.part").write_bytes(b"half")
        with mock.patch("builtins.print"):
            self.assertFalse(store.compare(server.FOLDER))
            store.send_all(server.FOLDER)
            self.assertTrue(store.compare(server.FOLDER))
            self.assertEqual(self.s3.dogs(), {f"dogs/{name}": name.encode() for name in names})
            by_hand = self.s3.files[f"dogs/{names[0]}"]
            del by_hand["ChecksumSHA256"]
            self.assertTrue(store.compare(server.FOLDER))
            by_hand["data"] = b"other"
            self.assertFalse(store.compare(server.FOLDER))
        self.assertEqual(len(list(server.FOLDER.glob("*.bin"))), 3)

    def test_only_a_dog_that_is_looked_at_gets_a_new_date(self):
        dog_id = self.ask()
        self.work_once()
        file = self.s3.files[f"dogs/v{server.VERSION}-{dog_id}.bin"]
        long_ago = file["LastModified"] = datetime.now(UTC) - timedelta(days=80)
        store._checked.clear()  # 서버를 껐다 켬
        store.send_all(server.FOLDER)
        self.assertEqual(file["LastModified"], long_ago)
        self.status(dog_id)
        self.settle()
        self.assertGreater(file["LastModified"], long_ago)
        calls = len(self.s3.calls)
        self.status(dog_id)
        self.settle()
        self.assertEqual(len(self.s3.calls), calls)  # 하루에 한 번만 한다

    def test_file_that_is_not_in_s3_yet_is_never_removed(self):
        file = server.FOLDER / f"v7-{uuid.uuid4().hex}.bin"
        file.write_bytes(b"dog")
        long_ago = time.time() - 100 * DAY
        os.utime(file, (long_ago, long_ago))
        server._clean()
        self.assertTrue(file.exists())
        store.send_all(server.FOLDER)
        server._clean()
        self.assertFalse(file.exists())

    def test_nothing_is_asked_without_a_bucket(self):
        with mock.patch.object(store, "BUCKET", ""):
            dog_id = self.ask()
            self.work_once()
            self.assertEqual(self.status(dog_id), "done")
            self.assertEqual(server.status(uuid.uuid4()).status_code, 404)
        self.assertEqual(self.s3.calls, [])


if __name__ == "__main__":
    unittest.main()
