import json
from unittest.mock import Mock
from urllib.parse import parse_qs, urlsplit

import pytest

from app.place_sync import collect
from app.place_sync.coordinates import coordinates
from app.place_sync.normalize import normalize


def item(number="001"):
    return {
        "MNG_NO": number,
        "BPLC_NM": "  행복한   강아지 ",
        "ROAD_NM_ADDR": " 서울   길 1 ",
        "LOTNO_ADDR": "서울 **",
        "SALS_STTS_CD": "01",
        "DTL_SALS_STTS_NM": "정상",
        "DAT_UPDT_PNT": "2026-12-30 21:32:50",
        "TELNO": "02-1234-5678",
        "CRD_INFO_X": "200000",
        "CRD_INFO_Y": "500000",
    }


def page(rows, n=1, total=1):
    return {
        "response": {
            "header": {"resultCode": "0"},
            "body": {"pageNo": n, "numOfRows": 100, "totalCount": total, "items": {"item": rows}},
        }
    }


@pytest.fixture
def keys():
    return collect.Keys(_env_file=None, grooming_key="g%2B", boarding_key="b", hospital_key="h")


def test_normalized_fields_and_hash():
    row = item()
    result = normalize("grooming", row)
    assert result["managementNo"] == "001"
    assert result["name"] == "행복한 강아지"
    assert result["address"] == "서울 길 1"
    assert result["phone"] == "0212345678"
    assert result["sourceUpdatedAt"] == "2026-12-30T21:32:50+09:00"
    assert result["longitude"] == pytest.approx(127.00078354, abs=1e-7)
    assert result["latitude"] == pytest.approx(38.00274602, abs=1e-7)
    row.update(TELNO="02 1234 5678", DAT_UPDT_PNT="2026-12-31 00:00:00")
    assert normalize("grooming", row)["payloadHash"] == result["payloadHash"]
    row["BPLC_NM"] = "변경"
    assert normalize("grooming", row)["payloadHash"] != result["payloadHash"]


# PROJ 9.8.1, EPSG:5174 → 4326 (EPSG:5191), always_xy=True.
# 원점에서 떨어진 점도 검사해 회전 방향과 기준점 오류를 잡는다.
@pytest.mark.parametrize(
    ("x", "y", "lon", "lat"),
    [
        ("198123.45", "451234.56", 126.97954829, 37.56338922),
        ("150000", "120000", 126.45589210, 34.57703247),
        ("389000", "185000", 129.07471152, 35.14641864),
        ("158000", "31000", 126.54739376, 33.77508088),
        ("480000", "470000", 130.17490780, 37.68973913),
        ("90000", "340000", 125.77216791, 36.55475747),
    ],
)
def test_coordinates_match_proj(x, y, lon, lat):
    assert coordinates(x, y) == pytest.approx((lon, lat), abs=1e-7)


@pytest.mark.parametrize(
    ("code", "status"),
    [("01", "active"), ("02", "suspended"), ("03", "closed"), ("04", "unknown"), ("99", "unknown")],
)
def test_status_and_missing_coordinates(code, status):
    row = item() | {
        "SALS_STTS_CD": code,
        "DTL_SALS_STTS_NM": "",
        "CRD_INFO_X": "NaN",
        "ROAD_NM_ADDR": "",
    }
    result = normalize("boarding", row)
    assert result["status"] == status
    assert result["latitude"] is result["longitude"] is None
    assert result["address"] == "서울 **"
    assert result["licenseType"] == "boarding"


def test_three_sources_and_pagination(monkeypatch, keys, tmp_path):
    def read(kind, n, key):
        assert key == {"grooming": "g+", "boarding": "b", "hospital": "h"}[kind]
        if n == 1:
            return page([item(str(i)) for i in range(100)], total=101)
        return page(item("101"), n=2, total=101)

    monkeypatch.setattr(collect, "fetch", read)
    path = tmp_path / "result.json"
    assert collect.collect(path, keys) == dict.fromkeys(collect.SERVICES, 101)
    rows = json.loads(path.read_text("utf8"))["licenses"]
    assert len({(r["licenseType"], r["managementNo"]) for r in rows}) == 303


@pytest.mark.parametrize(
    "bad",
    [
        page([]),
        page([item("")]),
        page([item()], n=2),
        page([], total=0),
        page([item(), item()], total=2),
        {"response": {"header": {"resultCode": "30"}}},
        {},
    ],
)
def test_late_failure_preserves_file(monkeypatch, keys, tmp_path, bad):
    path = tmp_path / "result.json"
    path.write_text("old")
    monkeypatch.setattr(
        collect, "fetch", lambda kind, n, key: bad if kind == "hospital" else page([item()])
    )
    with pytest.raises(ValueError, match="hospital"):
        collect.collect(path, keys)
    assert path.read_text() == "old"


@pytest.mark.parametrize("last", [page([item("0")], 2, 101), page([item("100")], 2, 102)])
def test_duplicate_or_changed_total(last):
    first = page([item(str(i)) for i in range(100)], total=101)
    with pytest.raises(ValueError, match="2페이지"):
        collect.collect_kind("hospital", lambda n: first if n == 1 else last)


def test_network_retry_and_query(monkeypatch):
    conn = Mock()
    conn.getresponse.side_effect = [
        TimeoutError(),
        Mock(status=503),
        Mock(status=200, read=lambda: b"{}"),
    ]
    monkeypatch.setattr(collect, "HTTPSConnection", lambda *args, **kwargs: conn)
    monkeypatch.setattr(collect.time, "sleep", lambda n: None)
    assert collect.fetch("hospital", 2, "a+b") == {}
    assert conn.close.call_count == 3
    url = urlsplit(conn.request.call_args.args[1])
    assert url.path == "/1741000/animal_hospitals/info"
    assert parse_qs(url.query) == {
        "serviceKey": ["a+b"],
        "pageNo": ["2"],
        "numOfRows": ["100"],
        "returnType": ["json"],
    }


def test_auth_failure_does_not_retry_or_show_key(monkeypatch):
    conn = Mock()
    conn.getresponse.return_value.status = 403
    monkeypatch.setattr(collect, "HTTPSConnection", lambda *args, **kwargs: conn)
    with pytest.raises(ValueError, match="^HTTP 403$"):
        collect.fetch("boarding", 1, "private-key")
    assert conn.request.call_count == 1


def test_blank_credentials_stop_before_first_request(monkeypatch, keys, tmp_path):
    fetch = Mock()
    monkeypatch.setattr(collect, "fetch", fetch)
    keys = keys.model_copy(update={"hospital_key": collect.SecretStr(" ")})
    with pytest.raises(ValueError, match="DATA_GO_KR_HOSPITAL_KEY"):
        collect.collect(tmp_path / "licenses.json", keys)
    fetch.assert_not_called()


def test_write_error_keeps_previous_snapshot(monkeypatch, keys, tmp_path):
    path = tmp_path / "licenses.json"
    path.write_text("old")
    monkeypatch.setattr(collect, "fetch", lambda kind, n, key: page([item()]))
    monkeypatch.setattr(collect.json, "dump", Mock(side_effect=OSError("disk full")))
    with pytest.raises(OSError, match="disk full"):
        collect.collect(path, keys)
    assert list(tmp_path.iterdir()) == [path]
    assert path.read_text() == "old"
