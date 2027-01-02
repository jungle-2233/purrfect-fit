import json
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, text

from app.core.db import engine
from app.pets.models import Pet
from app.place_favorites.models import PlaceFavorite
from app.place_sync import auto_refresh, guard, policy, refresh_confirmed, scheduler
from app.place_sync.guard import PlaceState, inspect_latest, restore_places
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.place_sync.normalize import normalize
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.users.models import User


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.setenv("DISCORD_WEBHOOK_DATA_ALERT", "")


@pytest.fixture
def runs(db, tmp_path, monkeypatch):
    counts = dict(grooming=1, boarding=1, hospital=1)
    rows = [normalize(kind, dict(MNG_NO="001", BPLC_NM=kind, SALS_STTS_CD="01")) for kind in counts]

    def collect(path, keys):
        path.write_text(json.dumps(dict(counts=counts, licenses=rows)), encoding="utf-8")
        return counts

    monkeypatch.setattr(scheduler, "JOB", str(uuid4()))
    monkeypatch.setattr(scheduler, "Keys", lambda: None)
    monkeypatch.setattr(scheduler, "collect", collect)
    now = datetime.now(UTC)
    scheduler.run(db, tmp_path, now - timedelta(days=1), daily=False)
    first = scheduler.latest_snapshot(db)
    assert inspect_latest(db, tmp_path)["baseline"]
    rows[0]["status"] = "closed"
    scheduler.run(db, tmp_path, now, daily=False)
    return first, scheduler.latest_snapshot(db)


def test_guard_does_not_fall_back_after_failure(db, tmp_path, runs):
    runs[1].status = "failed"
    db.flush()
    with pytest.raises(ValueError, match="완료된 수집 이력 없음"):
        inspect_latest(db, tmp_path)


def test_guard_recomputes_changes(db, tmp_path, runs):
    _, latest = runs
    result = inspect_latest(db, tmp_path)
    assert result["runId"] == str(latest.id)
    assert result["deltaCounts"] == {"unchanged": 2, "status_changed": 1}
    latest.counts = {**latest.counts, "deltaCounts": {}}
    with pytest.raises(ValueError, match="집계 불일치"):
        inspect_latest(db, tmp_path)


@pytest.mark.parametrize("index", [0, 1])
def test_guard_detects_corrupt_collection(db, tmp_path, runs, index):
    path = tmp_path / str(runs[index].id) / "licenses.json"
    path.write_bytes(b"{}")
    with pytest.raises(ValueError, match="손상"):
        inspect_latest(db, tmp_path)


def test_guard_checks_full_report_and_missing_file(db, tmp_path, runs):
    path = tmp_path / runs[1].report_key
    report = json.loads(path.read_bytes())
    report["licenses"][0]["name"] = "changed"
    path.write_text(json.dumps(report), encoding="utf-8")
    with pytest.raises(ValueError, match="재계산"):
        inspect_latest(db, tmp_path)
    path.unlink()
    with pytest.raises(FileNotFoundError):
        inspect_latest(db, tmp_path)


def test_guard_uses_collection_lock(db, tmp_path):
    with engine.begin() as conn:
        conn.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": scheduler.LOCK})
        with pytest.raises(ValueError, match="진행 중"):
            inspect_latest(db, tmp_path)
        run_id = uuid4()
        with pytest.raises(ValueError, match="진행 중"):
            guard.apply_plan(db, tmp_path, run_id, {})
        db.commit()
        assert (
            db.scalar(
                select(PlaceSyncLog.id).where(
                    PlaceSyncLog.input_manifest["runId"].astext == str(run_id)
                )
            )
            is None
        )


def test_restore_rolls_back_first_row_on_later_conflict(db):
    places = [
        Place(
            name="미용",
            categories=["grooming"],
            source_key=f"data-go-kr:{uuid4()}",
            address="기존",
            is_active=True,
        )
        for _ in range(2)
    ]
    db.add_all(places)
    db.flush()
    places.sort(key=lambda row: row.id)
    before = [PlaceState.capture(row) for row in places]
    for row in places:
        row.address = "갱신"
    db.flush()
    changes = [(old, PlaceState.capture(row)) for old, row in zip(before, places, strict=True)]
    with pytest.raises(ValueError, match="중복"):
        restore_places(db, changes * 2)
    with db.begin_nested() as transaction:
        places[1].phone = "후속 수정"
        db.flush()
        with pytest.raises(ValueError, match="반영 후"):
            restore_places(db, changes)
        db.expire_all()
        assert places[0].address == "갱신"
        assert places[1].phone == "후속 수정"
        transaction.rollback()
    restore_places(db, changes)
    db.expire_all()
    assert [row.address for row in places] == ["기존", "기존"]


@pytest.mark.parametrize(
    ("changed", "total", "blocked"),
    [(0, 0, False), (1, 21, False), (1, 20, True), (99, 2001, False), (100, 3000, True)],
)
def test_threshold_counts_distinct_matched_places(changed, total, blocked):
    places = [
        dict(sourceKey=str(i), action="change_candidate" if i < changed else "unchanged")
        for i in range(total)
    ]
    rows = [
        dict(
            sourceKey=str(i), matchStatus="matched", delta="updated" if i < changed else "unchanged"
        )
        for i in range(total)
    ]
    report = dict(
        places=places + [dict(sourceKey="pending", action="change_candidate")],
        licenses=rows + rows[:1],
        deltaCounts={},
    )
    assert bool(policy.stop_reason(report, daily=True)) is blocked
    for row in rows:
        row["delta"] = "unchanged"
    assert policy.stop_reason(report, daily=True) is None
    assert bool(policy.stop_reason(report)) is blocked
    report["licenses"].append(dict(delta="missing", matchStatus=None))
    assert policy.stop_reason(report) == "인허가 누락"


def test_discord_redacts_failure(monkeypatch, capsys):
    from unittest.mock import Mock

    connection = Mock()
    monkeypatch.setenv("DISCORD_WEBHOOK_DATA_ALERT", "https://discord.com/api/webhooks/123/secret")
    monkeypatch.setattr(policy, "HTTPSConnection", lambda *a, **kw: connection)
    connection.getresponse.return_value.status = 204
    policy.notify("수집 실패")
    payload = json.loads(connection.request.call_args.args[2])
    assert "수집 실패" in payload["content"]
    assert payload["allowed_mentions"] == {"parse": []}
    connection.request.side_effect = OSError("secret")
    policy.notify("수집 실패")
    assert capsys.readouterr().out == "공공데이터 개발 알림 전송 실패\n"


@pytest.fixture
def batch(db, tmp_path, monkeypatch):
    monkeypatch.setattr(scheduler, "JOB", str(uuid4()))
    monkeypatch.setattr(scheduler, "Keys", lambda: None)
    now = datetime.now(UTC)
    seed = PlaceSyncLog(mode="apply", status="success", started_at=now)
    db.add(seed)
    db.flush()
    rows = []
    for i in range(21):
        place = Place(
            name=f"shop{i}",
            categories=["grooming"],
            source_key=f"data-go-kr:{i}",
            address="old",
            is_active=True,
        )
        db.add(place)
        db.flush()
        db.add(
            PlaceLicense(
                place_id=place.id,
                source="mois",
                license_type="grooming",
                management_no=str(i),
                match_status="matched",
                status="active",
                last_seen_at=now,
                last_seen_run_id=seed.id,
                payload_hash="x",
            )
        )
        rows.append(
            normalize(
                "grooming",
                dict(
                    MNG_NO=str(i),
                    BPLC_NM=place.name,
                    ROAD_NM_ADDR="new" if not i else "old",
                    SALS_STTS_CD="01",
                ),
            )
        )
    for kind in ("hospital", "boarding"):
        rows.append(normalize(kind, dict(MNG_NO=kind, BPLC_NM=kind, SALS_STTS_CD="01")))

    def collect(path, keys):
        counts = dict(grooming=21, boarding=1, hospital=1)
        path.write_text(json.dumps(dict(counts=counts, licenses=rows)), encoding="utf-8")
        return counts

    monkeypatch.setattr(scheduler, "collect", collect)
    assert scheduler.run(db, tmp_path, now, daily=False) == "pending_review"
    return scheduler.latest_snapshot(db).id, {"data-go-kr:0": {"address": "new"}}


def test_initial_refresh_requires_exact_approval_once(db, tmp_path, monkeypatch, batch):
    run_id, _ = batch
    data = json.loads((tmp_path / str(run_id) / "licenses.json").read_bytes())
    for i in range(2):
        place = db.scalar(select(Place).where(Place.source_key == f"data-go-kr:{i}"))
        place.address = "서울 강남구 테헤란로 12, 1층"
        place.latitude, place.longitude = 37.5, 127.0
        data["licenses"][i].update(
            address="서울 강남구 테헤란로 12, 2층",
            latitude=37.50001,
            longitude=127.0,
            payloadHash=f"new{i}",
        )
    db.commit()

    def collect(path, keys):
        path.write_text(json.dumps(data), encoding="utf-8")
        return data["counts"]

    monkeypatch.setattr(scheduler, "collect", collect)
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    with pytest.raises(ValueError, match="대량 변경"):
        auto_refresh.run(db, tmp_path, initial=True)
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    held = auto_refresh.run(db, tmp_path)
    assert not held["fields"]
    assert set(held["review"]) == {"data-go-kr:0", "data-go-kr:1"}
    preview = auto_refresh.run(db, tmp_path, initial=True)
    assert len(preview["changes"]) == 2
    with pytest.raises(ValueError, match="승인값"):
        auto_refresh.run(db, tmp_path, initial=True, apply=True, approval="wrong")
    assert place.address.endswith("1층")
    result = auto_refresh.run(db, tmp_path, initial=True, apply=True, approval=preview["approval"])
    assert result["updated"] == 2
    assert place.address.endswith("2층")
    with pytest.raises(ValueError, match="최초 정리 완료"):
        auto_refresh.run(db, tmp_path, initial=True)
    guard.restore_run(db, UUID(result["auditId"]))
    db.refresh(place)
    assert place.address.endswith("1층")


def test_daily_missed_change_stays_in_review(db, tmp_path, monkeypatch, batch):
    run_id, _ = batch
    data = json.loads((tmp_path / str(run_id) / "licenses.json").read_bytes())
    key = "data-go-kr:0"
    place = db.scalar(select(Place).where(Place.source_key == key))
    place.address = "서울 강남구 테헤란로 12, 1층"
    db.commit()
    row = data["licenses"][0]
    row.update(address=place.address, payloadHash="address")

    def collect(path, keys):
        path.write_text(json.dumps(data), encoding="utf-8")
        return data["counts"]

    monkeypatch.setattr(scheduler, "collect", collect)
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    row.update(phone="0298765432", payloadHash="phone")
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    assert auto_refresh.run(db, tmp_path)["fields"] == {key: ["phone"]}
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    held = auto_refresh.run(db, tmp_path, apply=True)
    assert held["updated"] == 0 and not held["fields"]
    assert held["review"] == {key: "미반영 차이 확인: phone"}
    row.update(address="서울 강남구 테헤란로 12, 2층", payloadHash="detail")
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    result = auto_refresh.run(db, tmp_path, apply=True)
    assert result["fields"] == {key: ["address"]}
    assert result["review"] == held["review"]
    assert place.phone is None and place.address == row["address"]


def test_daily_refresh(db, tmp_path, monkeypatch, batch):
    run_id, _ = batch
    data = json.loads((tmp_path / str(run_id) / "licenses.json").read_bytes())
    place = db.scalar(select(Place).where(Place.source_key == "data-go-kr:0"))
    assert not auto_refresh.run(db, tmp_path, max_distance_m=10, apply=True)["updated"]

    def collect(path, keys):
        path.write_text(json.dumps(data), encoding="utf-8")
        return data["counts"]

    monkeypatch.setattr(scheduler, "collect", collect)
    place.address = "new"
    db.commit()
    data["licenses"][0].update(phone="0212345678", payloadHash="changed")
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    preview = auto_refresh.run(db, tmp_path, max_distance_m=10)
    assert preview["fields"] == {place.source_key: ["phone"]}
    assert place.phone is None
    result = auto_refresh.run(db, tmp_path, max_distance_m=10, apply=True)
    assert result["updated"] == 1
    assert place.phone == "0212345678" and place.address == "new"
    assert auto_refresh.run(db, tmp_path, max_distance_m=10, apply=True)["updated"] == 0
    guard.restore_run(db, UUID(result["auditId"]))
    db.refresh(place)
    assert place.phone is None


@pytest.mark.parametrize("state", ["matched", "pending", "excluded", "excluded_no_place"])
def test_missing_license_before_and_after_review(db, tmp_path, monkeypatch, batch, state):
    alerts = []
    monkeypatch.setattr(policy, "notify", alerts.append)
    run_id, _ = batch
    data = json.loads((tmp_path / str(run_id) / "licenses.json").read_bytes())
    gone = data["licenses"].pop(0)
    data["counts"]["grooming"] -= 1

    def collect(path, keys):
        path.write_text(json.dumps(data), encoding="utf-8")
        return data["counts"]

    monkeypatch.setattr(scheduler, "collect", collect)
    link = db.scalar(
        select(PlaceLicense).where(
            PlaceLicense.license_type == "grooming",
            PlaceLicense.management_no == gone["managementNo"],
        )
    )
    if state == "excluded_no_place":
        link.place_id = None
        state = "excluded"
    link.match_status = state
    db.commit()
    for delta in ("missing", "not_observed"):
        status = scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
        log = scheduler.latest_snapshot(db)
        assert log.counts["deltaCounts"][delta] == 1
        if state == "excluded":
            assert status == "success" and log.error_summary is None
            assert inspect_latest(db, tmp_path)["deltaCounts"][delta] == 1
            assert not alerts
        else:
            assert status == "pending_review" and log.error_summary == "인허가 누락"
            assert alerts.pop() == "인허가 누락"
            with pytest.raises(ValueError, match="인허가 누락"):
                inspect_latest(db, tmp_path)

    link.match_status = "excluded"
    db.commit()
    assert scheduler.run(db, tmp_path, datetime.now(UTC), daily=False) == "success"
    assert inspect_latest(db, tmp_path)["deltaCounts"]["not_observed"] == 1
    assert not alerts


def test_apply_restore_and_expire(db, tmp_path, batch):
    log = guard.apply_plan(db, tmp_path, *batch)
    place = db.scalar(select(Place).where(Place.source_key == "data-go-kr:0"))
    assert place.address == "new"
    with pytest.raises(ValueError, match="이미 반영"):
        guard.apply_plan(db, tmp_path, *batch)
    guard.restore_run(db, log.id)
    db.commit()
    assert place.address == "old"
    with pytest.raises(ValueError, match="복구 가능한"):
        guard.restore_run(db, log.id)
    scheduler.cleanup(db, tmp_path, log.finished_at + timedelta(days=29))
    assert "backup" in log.input_manifest
    scheduler.cleanup(db, tmp_path, log.finished_at + timedelta(days=30))
    assert "backup" not in log.input_manifest
    assert log.counts == {"updated": 1}


def test_confirmed_refresh_preserves_favorite_and_reservation(
    db, tmp_path, batch, monkeypatch,
):
    run_id, _ = batch
    data = json.loads((tmp_path / str(run_id) / "licenses.json").read_bytes())
    place = db.scalar(select(Place).where(Place.source_key == "data-go-kr:0"))
    place.phone, place.latitude, place.longitude = "021234567", 37.5, 127.0
    original = (place.address, place.phone, place.latitude, place.longitude)
    row = next(r for r in data["licenses"] if r["managementNo"] == "0")
    row.update(phone="029876543", latitude=37.5001, longitude=127.0001)
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    db.add(user)
    db.flush()
    pet = Pet(user_id=user.id, name="콩이")
    service = PlaceService(
        place_id=place.id, service_type="grooming", name="미용", price=20000,
    )
    favorite = PlaceFavorite(user_id=user.id, place_id=place.id)
    db.add_all([pet, service, favorite])
    db.flush()
    now = datetime.now(UTC)
    reservation = Reservation(
        user_id=user.id, pet_id=pet.id, service_id=service.id,
        start_at=now, end_at=now + timedelta(hours=1), total_price=20000,
        status="confirmed", booking_mode="auto", quote_snapshot={"price": 20000},
        selected_options=[],
    )
    db.add(reservation)
    db.commit()
    ids = place.id, favorite.id, reservation.id, service.id

    def collect(path, keys):
        path.write_text(json.dumps(data), encoding="utf-8")
        return data["counts"]

    monkeypatch.setattr(scheduler, "collect", collect)
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    plan, _ = refresh_confirmed.preview(db, tmp_path)
    plan = refresh_confirmed.ReviewedPlan.model_validate_json(plan.model_dump_json())
    assert set(plan.changes[place.source_key]) == {"address", "phone", "latitude", "longitude"}
    assert (place.address, place.phone, place.latitude, place.longitude) == original
    wrong = plan.model_copy(deep=True)
    wrong.changes[place.source_key]["phone"].after = "0000000"
    with pytest.raises(ValueError, match="변경 전후 값"):
        refresh_confirmed.apply_reviewed(db, tmp_path, wrong)
    partial = plan.model_copy(deep=True)
    del partial.changes[place.source_key]["longitude"]
    with pytest.raises(ValueError, match="좌표 성분"):
        refresh_confirmed.apply_reviewed(db, tmp_path, partial)

    result = refresh_confirmed.apply_reviewed(db, tmp_path, plan)
    assert result["updated"] == 1
    assert (place.address, place.phone, place.latitude, place.longitude) == (
        "new", "029876543", 37.5001, 127.0001,
    )
    updated_at = place.updated_at
    assert refresh_confirmed.apply_reviewed(db, tmp_path, plan) == {
        "updated": 0, "auditId": result["auditId"],
    }
    assert place.updated_at == updated_at
    db.commit()

    def check_links():
        db.expire_all()
        assert db.get(PlaceFavorite, ids[1]).place_id == ids[0]
        saved = db.get(Reservation, ids[2])
        assert saved.service_id == ids[3] and saved.status == "confirmed"
        assert saved.quote_snapshot == {"price": 20000}
        assert db.get(PlaceService, saved.service_id).place_id == ids[0]

    check_links()
    guard.restore_run(db, UUID(result["auditId"]))
    db.commit()
    check_links()
    assert (place.address, place.phone, place.latitude, place.longitude) == original


@pytest.mark.parametrize("protected", ["pending", "hidden", "renamed", "demo"])
def test_confirmed_refresh_excludes_unreviewable_places(
    db, tmp_path, batch, monkeypatch, protected,
):
    run_id, _ = batch
    data = json.loads((tmp_path / str(run_id) / "licenses.json").read_bytes())
    key = "data-go-kr:0"
    place = db.scalar(select(Place).where(Place.source_key == key))
    if protected == "pending":
        link = db.scalar(select(PlaceLicense).where(PlaceLicense.place_id == place.id))
        link.match_status = "pending"
    elif protected == "hidden":
        place.is_active = False
    elif protected == "renamed":
        place.name = "기존과 다른 상호"
    else:
        place.is_demo = True
    db.commit()

    def collect(path, keys):
        path.write_text(json.dumps(data), encoding="utf-8")
        return data["counts"]

    monkeypatch.setattr(scheduler, "collect", collect)
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    plan, _ = refresh_confirmed.preview(db, tmp_path)
    assert key not in plan.changes
    assert place.address == "old"
    assert place.is_active is (protected != "hidden")


def test_apply_failure_after_flush(db, tmp_path, batch, monkeypatch):
    def fail(state):
        raise OSError("secret")

    monkeypatch.setattr(guard, "_encode", fail)
    with pytest.raises(OSError):
        guard.apply_plan(db, tmp_path, *batch)
    assert db.scalar(select(Place.address).where(Place.source_key == "data-go-kr:0")) == "old"
    log = db.scalar(
        select(PlaceSyncLog).where(PlaceSyncLog.mode == "apply", PlaceSyncLog.status == "failed")
    )
    assert log.error_summary == "반영 실패 (OSError)"
    assert "backup" not in log.input_manifest
