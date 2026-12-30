"""사이트의 화면 코드를 크롬에서 그대로 돌려, 사진을 줄이고 3D 강아지를 찍는다. 새 패키지 없이 컴퓨터에 깔린 크롬만 쓴다."""

import base64
import io
import itertools
import json
import mimetypes
import os
import queue
import shutil
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

from PIL import Image

HERE = Path(__file__).parent
SITE = Path(os.environ.get("CHECK_SITE") or HERE.parents[2] / "frontend")
CHROMES = (
    os.environ.get("CHROME"),
    shutil.which("google-chrome"),
    shutil.which("chrome"),
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
)
PATIENCE = 180  # 한 번 찍는 데 기다리는 가장 긴 시간(초)


class Browser:
    """with Browser() as browser: 안에서 shrink와 shoot을 부른다"""

    def __enter__(self):
        self._jobs, self._answers, self._ids, self._files = queue.Queue(), {}, itertools.count(), {}
        browser = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def _send(self, data, kind="application/json"):
                self.send_response(200)
                self.send_header("content-type", kind)
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                path = unquote(self.path.split("?")[0])
                if path == "/next":
                    return self._send(json.dumps(browser._jobs.get()).encode())
                if path in browser._files:
                    return self._send(browser._files[path], "application/octet-stream")
                root, name = (HERE, path[7:]) if path.startswith("/check/") else (SITE, path[1:])
                file = root / name
                if not file.is_file():
                    return self.send_error(404)
                kind = (
                    "text/javascript"
                    if file.suffix in (".js", ".mjs")
                    else mimetypes.guess_type(name)[0]
                )
                self._send(file.read_bytes(), kind or "application/octet-stream")

            def do_POST(self):
                body = self.rfile.read(int(self.headers["content-length"]))
                browser._answers.pop(int(self.path.rsplit("/", 1)[1])).put(json.loads(body))
                self._send(b"{}")

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._server.daemon_threads = True
        threading.Thread(target=self._server.serve_forever, daemon=True).start()
        chrome = next((c for c in CHROMES if c and Path(c).exists()), None)
        if chrome is None:
            raise SystemExit(
                "크롬을 찾지 못했어요. 환경 변수 CHROME에 크롬 실행 파일 자리를 넣어 주세요."
            )
        self._home = tempfile.mkdtemp(prefix="dog-check-")
        self._chrome = subprocess.Popen(
            [
                chrome, "--headless=new", "--no-first-run", "--no-sandbox", "--hide-scrollbars",
                "--force-device-scale-factor=1", "--use-gl=angle", "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-proxy-server",
                f"--user-data-dir={self._home}",
                f"http://127.0.0.1:{self._server.server_port}/check/screen.html",
            ],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )  # fmt: skip
        return self

    def __exit__(self, *_):
        self._chrome.terminate()
        self._chrome.wait()
        self._server.shutdown()
        shutil.rmtree(self._home, ignore_errors=True)

    def _ask(self, kind, data, **job):
        number = next(self._ids)
        url = f"/file/{number}/"
        name = url + ("dog.bin" if kind == "shoot" else "photo")
        self._files[name] = data
        answer = self._answers[number] = queue.Queue()
        self._jobs.put(dict(id=number, kind=kind, url=url if kind == "shoot" else name, **job))
        try:
            got = answer.get(timeout=PATIENCE)
        finally:
            del self._files[name]
        if isinstance(got, dict):
            raise RuntimeError(got["error"])
        return got

    def shrink(self, photo: bytes) -> bytes:
        """사이트가 서버로 보내기 전에 줄이는 것과 똑같이 줄인다"""
        return base64.b64decode(self._ask("shrink", photo)[0].split(",")[1])

    def shoot(self, dog: bytes, shots, size=None):
        """dog.bin을 찍는다 → [그림(RGBA)...], 치수를 맞춘 답"""
        *pictures, fit = self._ask("shoot", dog, shots=shots, size=size)
        opened = [Image.open(io.BytesIO(base64.b64decode(p.split(",")[1]))) for p in pictures]
        return opened, json.loads(fit)


def around(yaw, pitch, side=640, **more):
    """사이트 구도로, yaw도 돌고 pitch도 위에서"""
    return dict(yaw=yaw, pitch=pitch, width=side, height=side, **more)
