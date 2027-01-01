"""행정안전부 인허가 3종을 수집한다. 완전한 결과만 파일로 교체한다."""

import argparse
import json
import os
import time
from collections.abc import Callable
from datetime import UTC, datetime
from functools import partial
from http.client import HTTPException, HTTPSConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import unquote, urlencode

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.place_sync.normalize import normalize

SERVICES = {
    "grooming": "pet_grooming",
    "boarding": "animal_boarding",
    "hospital": "animal_hospitals",
}
PAGE_SIZE = 100


class Keys(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="DATA_GO_KR_", env_file=".env", extra="ignore")
    grooming_key: SecretStr
    boarding_key: SecretStr
    hospital_key: SecretStr

    def for_kind(self, kind: str) -> str:
        key = getattr(self, f"{kind}_key").get_secret_value().strip()
        if not key:
            raise ValueError(f"DATA_GO_KR_{kind.upper()}_KEY 설정 필요")
        return unquote(key)


def fetch(kind: str, page: int, key: str) -> dict:
    query = urlencode(dict(serviceKey=key, pageNo=page, numOfRows=PAGE_SIZE, returnType="json"))
    for attempt in range(3):
        conn = HTTPSConnection("apis.data.go.kr", timeout=20)
        try:
            conn.request("GET", f"/1741000/{SERVICES[kind]}/info?{query}")
            response = conn.getresponse()
            if response.status == 200:
                return json.loads(response.read())
            reason = f"HTTP {response.status}"
            if response.status not in (429, 500, 502, 503, 504):
                break
        except (OSError, HTTPException) as exc:
            reason = type(exc).__name__
        finally:
            conn.close()
        if attempt < 2:
            time.sleep(2**attempt)
    raise ValueError(reason)


def collect_kind(kind: str, read: Callable[[int], dict]) -> list[dict]:
    records = {}
    total = None
    page = 1
    while total is None or len(records) < total:
        try:
            response = read(page)["response"]
            code = str(response["header"]["resultCode"])
            if code not in {"0", "00"}:
                raise ValueError(f"API 오류 코드 {code[:10]}")
            body = response["body"]
            count = int(body["totalCount"])
            if count <= 0 or (total is not None and count != total):
                raise ValueError("전체 건수 누락 또는 수집 중 변경")
            total = count
            if int(body["pageNo"]) != page or int(body["numOfRows"]) != PAGE_SIZE:
                raise ValueError("페이지 번호 또는 크기 불일치")
            rows = body["items"]["item"]
            if isinstance(rows, dict):
                rows = [rows]
            if not isinstance(rows, list) or len(rows) != min(PAGE_SIZE, total - len(records)):
                raise ValueError("페이지 건수 불일치")
            for row in rows:
                record = normalize(kind, row)
                number = record["managementNo"]
                if number in records:
                    raise ValueError(f"관리번호 중복 {number}")
                records[number] = record
        except (KeyError, TypeError, ValueError, AttributeError) as exc:
            raise ValueError(f"{kind} {page}페이지 수집 실패 ({exc})") from None
        page += 1
    return [records[k] for k in sorted(records)]


def collect(output: Path, keys: Keys) -> dict[str, int]:
    started = datetime.now(UTC)
    data = []
    counts = {}
    tokens = {kind: keys.for_kind(kind) for kind in SERVICES}
    for kind, key in tokens.items():
        rows = collect_kind(kind, partial(fetch, kind, key=key))
        counts[kind] = len(rows)
        data.extend(rows)

    result = {
        "startedAt": started.isoformat(),
        "finishedAt": datetime.now(UTC).isoformat(),
        "counts": counts,
        "licenses": data,
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as directory:
        path = Path(directory) / "licenses.json"
        with path.open("w", encoding="utf-8") as tmp:
            json.dump(result, tmp, ensure_ascii=False, allow_nan=False)
        os.replace(path, output)
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="성공 시 교체할 JSON 파일")
    args = parser.parse_args()
    if args.output.suffix.lower() != ".json":
        parser.error("출력 경로는 .json 파일이어야 합니다.")
    try:
        keys = Keys()
    except ValueError:
        parser.error(
            "DATA_GO_KR_GROOMING_KEY, DATA_GO_KR_BOARDING_KEY, DATA_GO_KR_HOSPITAL_KEY 확인"
        )
    try:
        print(json.dumps(collect(args.output, keys)))
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")


if __name__ == "__main__":
    main()
