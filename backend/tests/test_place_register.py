import json
from collections import Counter
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.notifications.models import Notification
from app.pets.models import Pet
from app.place_sync import auto_refresh, guard, register, scheduler
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.place_sync.normalize import normalize
from app.places.models import Place
from app.places.search import list_nearby
from app.places.trial import booking_service, trial_services
from app.reservations.models import Reservation
from app.users.models import User


def record(number, kind="grooming", **values):
    row = normalize(
        kind,
        dict(
            MNG_NO=number,
            BPLC_NM="업체" + number,
            ROAD_NM_ADDR="서울길 " + number,
            SALS_STTS_CD="01",
        ),
    )
    return row | dict(latitude=37.51, longitude=127.01) | values


@pytest.fixture
def feed(db, tmp_path, monkeypatch):
    monkeypatch.setenv("DISCORD_WEBHOOK_DATA_ALERT", "")
    monkeypatch.setattr(scheduler, "JOB", str(uuid4()))
    monkeypatch.setattr(scheduler, "Keys", lambda: None)
    rows = [record(kind, kind) for kind in ("grooming", "boarding", "hospital")]

    def collect(path, keys):
        counts = dict(Counter(row["licenseType"] for row in rows))
        path.write_text(json.dumps(dict(counts=counts, licenses=rows)), encoding="utf-8")
        return counts

    monkeypatch.setattr(scheduler, "collect", collect)
    now = datetime.now(UTC) - timedelta(hours=1)

    def run(*more, enabled=True, sync=False, daily=False):
        nonlocal now
        rows.extend(more)
        now += timedelta(seconds=1)
        return scheduler.run(db, tmp_path, now, daily=daily, register=enabled, sync_places=sync)

    assert run() == "success"
    assert not list_nearby(db, 37.51, 127.01)
    return run


def links(db):
    return {item.management_no: item for item in db.scalars(select(PlaceLicense))}


def test_sync_refresh_rollback_retry_replay_and_restore(db, feed, monkeypatch):
    update = record("updating", phone="0212345678")
    closing = record("closing")
    feed(update, closing, *(record(str(i)) for i in range(63)), sync=True)
    items = links(db)
    place_id = items["updating"].place_id
    place = db.get(Place, place_id)
    previous = scheduler.latest_snapshot(db).id
    update.update(phone="0298765432", payloadHash="phone")
    closing["status"] = "closed"
    original = auto_refresh.run
    alerts = []
    monkeypatch.setattr(scheduler.policy, "notify", alerts.append)

    def fail_after_update(*args, **kwargs):
        result = original(*args, **kwargs)
        assert result["updated"] == 1
        assert place.phone == "0298765432"
        assert links(db)["closing"].status == "closed"
        assert links(db)["added"].place_id
        raise RuntimeError("after refresh")

    with monkeypatch.context() as patch:
        patch.setattr(auto_refresh, "run", fail_after_update)
        assert feed(record("added"), sync=True) == "failed"
    assert alerts == ["기존 업체 정보 갱신 실패"]
    assert scheduler.latest_snapshot(db).id == previous
    assert place.phone == "0212345678"
    assert "added" not in links(db) and links(db)["closing"].status == "active"
    audits = select(PlaceSyncLog).where(
        PlaceSyncLog.input_manifest["job"].astext == scheduler.policy.APPLY_JOB
    )
    assert not db.scalar(audits)
    assert feed(sync=True) == "pending_review"
    log = scheduler.latest_snapshot(db)
    assert log.counts["placeSync"] == {"published": 1, "license_updates": 1, "notified": 0}
    assert log.counts["refresh"]["updated"] == 1
    audit_id = UUID(log.input_manifest["refreshAuditId"])
    assert db.scalars(audits).one().id == audit_id
    assert place.phone == "0298765432" and links(db)["updating"].place_id == place_id
    assert links(db)["closing"].status == "closed"
    feed(sync=True)
    assert scheduler.latest_snapshot(db).counts["refresh"]["updated"] == 0
    assert db.scalars(audits).one().id == audit_id
    guard.restore_run(db, audit_id)
    db.refresh(place)
    assert place.phone == "0212345678"
    assert links(db)["closing"].status == "closed" and links(db)["added"].place_id


def test_sync_combines_status_and_information_at_five_percent(db, feed):
    updating = record("contact")
    closing = record("closed")
    feed(updating, closing, *(record(str(i)) for i in range(38)), sync=True)
    closing["status"] = "closed"
    updating.update(phone="0212345678", payloadHash="phone")
    assert feed(sync=True) == "pending_review"
    log = scheduler.latest_snapshot(db)
    assert "영업 상태 포함 대량 변경 2/40" in log.error_summary
    assert "refresh" not in log.counts
    assert links(db)["closed"].status == "active"
    assert db.get(Place, links(db)["contact"].place_id).phone is None


def test_sync_keeps_missed_change_in_review(db, feed):
    row = record("missed")
    feed(row, sync=True)
    row.update(phone="0212345678", payloadHash="missed")
    feed(enabled=False)
    feed(sync=True)
    log = scheduler.latest_snapshot(db)
    place = db.get(Place, links(db)["missed"].place_id)
    assert log.counts["refresh"] == {"updated": 0, "review": 1}
    assert "phone" in log.input_manifest["refreshReview"][place.source_key]
    assert place.phone is None


def test_sync_places_publishes_and_applies_once(db, feed):
    row = record("041")
    others = [record(str(n)) for n in range(20)]
    assert feed(row, *others, enabled=False, sync=True, daily=True) == "pending_review"
    log = scheduler.latest_snapshot(db)
    assert log.counts["placeSync"] == {"published": 21, "license_updates": 0, "notified": 0}
    assert feed(sync=True, daily=True) == "already_run"
    place_id = links(db)["041"].place_id
    row["status"] = "closed"
    feed(enabled=False)
    assert links(db)["041"].status == "active"
    feed(sync=True)
    assert links(db)["041"].status == "closed"
    assert scheduler.latest_snapshot(db).counts["placeSync"]["license_updates"] == 1
    feed(sync=True)
    assert scheduler.latest_snapshot(db).counts["placeSync"]["license_updates"] == 0
    row["status"] = "active"
    feed(sync=True)
    assert links(db)["041"].status == "active"
    assert links(db)["041"].place_id == place_id
    row["status"] = others[0]["status"] = "closed"
    for _ in range(2):
        assert feed(sync=True) == "pending_review"
        assert "영업 상태 포함 대량 변경 2/21" in scheduler.latest_snapshot(db).error_summary
        assert links(db)["041"].status == "active"


def test_sync_places_rolls_back_publication(db, feed, monkeypatch):
    alerts = []
    monkeypatch.setattr(scheduler.policy, "notify", alerts.append)

    def fail(db, root, run_id):
        assert links(db)["042"].place_id
        raise ValueError("private details")

    monkeypatch.setattr(scheduler.closure, "apply_statuses", fail)
    previous = scheduler.latest_snapshot(db).id
    assert feed(record("042"), sync=True) == "failed"
    assert not links(db)
    assert not list_nearby(db, 37.51, 127.01)
    assert scheduler.latest_snapshot(db).id == previous
    assert alerts == ["인허가 상태 반영 실패"]


@pytest.mark.parametrize(
    "evidence", ["address", "phone", "linked_pending", "name_only", "other_kind"]
)
def test_sync_defers_closure_only_with_same_kind_reissue(db, feed, evidence):
    old = record("old", phone="0212345678")
    feed(old, *(record(str(n)) for n in range(24)), sync=True)
    place = db.get(Place, links(db)["old"].place_id)
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    (service,) = trial_services(place)
    db.add_all([user, service])
    db.flush()
    pet = Pet(user_id=user.id, name="테스트")
    db.add(pet)
    db.flush()
    start = datetime.now(UTC) + timedelta(days=1)
    reservation = Reservation(
        user_id=user.id,
        pet_id=pet.id,
        service_id=service.id,
        start_at=start,
        end_at=start + timedelta(hours=1),
        status="confirmed",
        booking_mode="auto",
        total_price=100,
        selected_options=[],
        quote_snapshot={"placeName": place.name, "serviceName": "미용", "isTrial": True},
    )
    db.add(reservation)
    db.commit()

    same_kind = evidence != "other_kind"
    replacement = record(
        "reissue",
        "grooming" if same_kind else "hospital",
        name=old["name"],
        address=old["address"]
        if evidence in ("address", "linked_pending", "other_kind")
        else "다른 주소",
        phone=old["phone"] if evidence == "phone" else None,
    )
    if evidence == "linked_pending":
        feed(replacement, sync=True)
        pending = links(db)["reissue"]
        assert pending.match_status == "pending"
        pending.place_id = place.id
        db.commit()
    old.update(status="closed", payloadHash="closed")
    incoming = () if evidence == "linked_pending" else (replacement,)
    assert feed(*incoming, sync=True) == "pending_review"
    assert links(db)["reissue"].match_reason == "new-place:duplicate"
    counts = scheduler.latest_snapshot(db).counts["placeSync"]
    notices = select(Notification).where(Notification.user_id == user.id)
    if evidence in ("address", "phone", "linked_pending"):
        assert counts == {"published": 0, "license_updates": 0, "notified": 0, "reissue_review": 1}
        assert links(db)["old"].status == "active"
        assert booking_service(db, place, service.id)
        assert not db.scalar(notices)
        assert feed(sync=True) == "pending_review"
        assert scheduler.latest_snapshot(db).counts["placeSync"] == counts
        assert not db.scalar(notices)
        assert booking_service(db, place, service.id)
    else:
        assert counts == {"published": 0, "license_updates": 1, "notified": 1}
        assert links(db)["old"].status == "closed"
        with pytest.raises(HTTPException) as error:
            booking_service(db, place, service.id)
        assert error.value.status_code == 409
        assert len(db.scalars(notices).all()) == 1
    assert reservation.status == "confirmed"


def test_status_threshold_recovery_uses_collection_only_run(db, feed, tmp_path):
    closing = [record("close1"), record("close2")]
    contact = record("contact")
    feed(*closing, contact, *(record(str(n)) for n in range(22)), sync=True)
    for row in closing:
        row.update(status="closed", payloadHash="closed")
    contact.update(phone="0212345678", payloadHash="contact")
    assert feed(sync=True) == "pending_review"
    stopped = scheduler.latest_snapshot(db)
    assert "영업 상태 포함 대량 변경 3/25" in stopped.error_summary
    with pytest.raises(ValueError, match="대량 변경"):
        scheduler.closure.apply_statuses(db, tmp_path, stopped.id)
    assert all(links(db)[row["managementNo"]].status == "active" for row in closing)

    assert feed(enabled=False) == "pending_review"
    fresh = scheduler.latest_snapshot(db)
    assert fresh.id != stopped.id and "placeSync" not in fresh.counts
    assert scheduler.closure.apply_statuses(db, tmp_path, fresh.id)["license_updates"] == 2
    db.commit()
    assert all(links(db)[row["managementNo"]].status == "closed" for row in closing)
    feed(sync=True)
    place = db.get(Place, links(db)["contact"].place_id)
    assert place.phone is None
    review = scheduler.latest_snapshot(db).input_manifest["refreshReview"]
    assert "phone" in review[place.source_key]


def test_sync_failure_after_notice_and_manual_recovery(db, feed, monkeypatch):
    alerts = []
    monkeypatch.setattr(scheduler.policy, "notify", alerts.append)
    row = record("closing")
    feed(row, *(record(str(n)) for n in range(40)), sync=True)
    previous = scheduler.latest_snapshot(db).id
    place = db.get(Place, links(db)["closing"].place_id)
    user = User(email=f"{uuid4()}@example.com", display_name="보호자")
    (service,) = trial_services(place)
    db.add_all([user, service])
    db.flush()
    pet = Pet(user_id=user.id, name="테스트")
    db.add(pet)
    db.flush()
    start = datetime.now(UTC) + timedelta(days=1)
    booking = Reservation(
        user_id=user.id,
        pet_id=pet.id,
        service_id=service.id,
        start_at=start,
        end_at=start + timedelta(hours=1),
        status="confirmed",
        booking_mode="auto",
        total_price=100,
        selected_options=[],
        quote_snapshot={"placeName": place.name, "serviceName": "미용", "isTrial": True},
    )
    db.add(booking)
    db.commit()
    notices = select(Notification).where(Notification.user_id == user.id)
    original = scheduler.closure.apply_statuses

    def interrupt(db, root, run_id):
        result = original(db, root, run_id)
        db.flush()
        assert result == {"license_updates": 1, "notified": 1}
        assert db.scalar(notices)
        raise RuntimeError("private details")

    row["status"] = "closed"
    with monkeypatch.context() as patch:
        patch.setattr(scheduler.closure, "apply_statuses", interrupt)
        assert feed(record("new"), sync=True, daily=True) == "failed"
    failed = db.scalars(
        select(PlaceSyncLog).where(*scheduler.job_filters(), PlaceSyncLog.status == "failed")
    ).one()
    assert failed.error_summary == "인허가 상태 반영 실패 (RuntimeError)"
    assert alerts == ["인허가 상태 반영 실패"]
    assert "new" not in links(db) and links(db)["closing"].status == "active"
    assert not db.scalar(notices) and booking.status == "confirmed"
    assert scheduler.latest_snapshot(db).id == previous
    assert feed(sync=True, daily=True) == "already_run"
    assert feed(sync=True) == "pending_review"
    retry = scheduler.latest_snapshot(db)
    assert retry.input_manifest["retryOf"] == str(failed.id)
    assert retry.input_manifest["previousRunId"] == str(previous)
    assert retry.counts["placeSync"] == {"published": 1, "license_updates": 1, "notified": 1}
    new_id = links(db)["new"].place_id
    feed(sync=True)
    assert scheduler.latest_snapshot(db).counts["placeSync"] == {
        "published": 0,
        "license_updates": 0,
        "notified": 0,
    }
    assert links(db)["new"].place_id == new_id
    assert links(db)["closing"].status == "closed"
    assert booking.status == "confirmed" and len(db.scalars(notices).all()) == 1


@pytest.mark.parametrize("committed", [False, True])
def test_sync_final_commit_failure(db, feed, monkeypatch, committed):
    commit = db.commit
    alerts = []
    monkeypatch.setattr(scheduler.policy, "notify", alerts.append)
    injected = False

    def unreliable_commit():
        nonlocal injected
        if not injected and any(
            isinstance(log, PlaceSyncLog) and "placeSync" in log.counts for log in db.dirty
        ):
            injected = True
            if committed:
                commit()
            raise ConnectionError("lost response")
        commit()

    with monkeypatch.context() as patch:
        patch.setattr(db, "commit", unreliable_commit)
        result = feed(record("043"), sync=True)
    assert injected
    assert result == ("pending_review" if committed else "failed")
    assert alerts == ([] if committed else ["최종 저장 실패"])
    assert ("043" in links(db)) == committed
    feed(sync=True)
    assert list(links(db)) == ["043"]
    assert len(list_nearby(db, 37.51, 127.01)) == 1


def test_alert_failure_keeps_blocked_result(db, feed, monkeypatch, capsys):
    def offline(_):
        raise RuntimeError("private webhook")

    monkeypatch.setattr(scheduler.policy, "notify", offline)
    assert feed(*(record(str(n)) for n in range(100)), sync=True) == "pending_review"
    assert "대량 변경" in scheduler.latest_snapshot(db).error_summary
    assert not list_nearby(db, 37.51, 127.01)
    output = capsys.readouterr().out
    assert "알림 전송 실패" in output and "private webhook" not in output


def test_sync_places_skips_statuses_on_registration_stop(db, feed, monkeypatch):
    feed(*(record(str(n)) for n in range(19)))
    monkeypatch.setattr(scheduler.closure, "apply_statuses", lambda *_: pytest.fail())
    assert feed(record("020"), sync=True) == "pending_review"
    assert links(db)["020"].match_reason == "new-place:blocked"
    assert "placeSync" not in scheduler.latest_snapshot(db).counts


def test_default_keeps_dry_run(db, feed):
    assert feed(record("100"), enabled=False) == "pending_review"
    assert not links(db)
    assert not list_nearby(db, 37.51, 127.01)


def test_publication_and_replay(db, tmp_path, feed):
    assert feed(record("001"), record("002", "hospital")) == "pending_review"
    items = links(db)
    assert set(items) == {"001", "002"}
    assert all(item.match_status == "matched" for item in items.values())
    nearby = list_nearby(db, 37.51, 127.01)
    assert {item.place_id for item in nearby} == {item.place_id for item in items.values()}
    assert {tuple(item.categories) for item in nearby} == {("grooming",), ("hospital",)}
    assert guard.inspect_latest(db, tmp_path)["deltaCounts"]["added"] == 2
    assert feed() == "success"
    assert list_nearby(db, 37.51, 127.01) == nearby
    audit = db.scalars(select(PlaceSyncLog).where(PlaceSyncLog.mode == "apply")).one()
    assert audit.counts == {"published": 2}


def test_duplicate_and_incomplete_rechecked_without_new_delta(db, feed):
    hidden = Place(name="기존", categories=["grooming"], phone="02-1234-5678", is_active=False)
    db.add(hidden)
    db.commit()
    duplicate = record("003", phone="0212345678")
    incomplete = record("004", latitude=None)
    assert (
        feed(duplicate, incomplete, record("005", "boarding"), record("006", name="기존"))
        == "pending_review"
    )
    assert {n: item.match_reason for n, item in links(db).items()} == {
        "003": "new-place:duplicate",
        "004": "new-place:incomplete",
        "005": "new-place:lodging_unverified",
        "006": "new-place:duplicate",
    }
    assert not list_nearby(db, 37.51, 127.01)
    incomplete["latitude"] = 37.51
    duplicate["phone"] = "0211112222"
    feed()
    result = links(db)
    assert {n for n, item in result.items() if item.place_id} == {"003", "004"}
    assert not hidden.is_active
    assert len(list_nearby(db, 37.51, 127.01)) == 2
    assert not list_nearby(db, 37.51, 127.01, "hotel")


def test_held_inactive_manual_exclusion_and_same_batch(db, feed):
    row = record("010", address="서울 **")
    feed(
        row,
        record("011", name="같은 상호"),
        record("012", "boarding", name="같은 상호"),
        record("013", longitude=0),
    )
    assert all(not link.place_id for link in links(db).values())
    item = links(db)["013"]
    item.match_status = "excluded"
    db.commit()
    row.update(address="보완 주소", status="closed")
    feed()
    assert links(db)["010"].match_reason == "new-place:inactive"
    assert links(db)["013"].match_status == "excluded"
    assert not list_nearby(db, 37.51, 127.01)


def test_manual_review_is_not_claimed_and_stale_data_cannot_publish(db, feed):
    before = "2027-01-01T00:00:00+09:00"
    after = "2027-01-02T00:00:00+09:00"
    stale = record("031", longitude=None, sourceUpdatedAt=after)
    manual = record("032", address=None)
    feed(stale, manual)
    item = links(db)["032"]
    item.match_reason = "manual-review"
    db.commit()
    manual["address"] = "서울길 32"
    stale.update(longitude=127.01, sourceUpdatedAt=before)
    feed()
    assert links(db)["031"].match_reason == "new-place:stale"
    assert links(db)["032"].match_reason == "manual-review"
    assert not list_nearby(db, 37.51, 127.01)
    stale["sourceUpdatedAt"] = after
    feed()
    assert links(db)["031"].match_status == "matched"
    assert links(db)["032"].place_id is None


def test_five_percent_blocks_then_rechecks(db, feed):
    feed(*(record(str(n)) for n in range(19)))
    feed(record("020"))
    assert links(db)["020"].match_reason == "new-place:blocked"
    assert "1/20" in scheduler.latest_snapshot(db).error_summary
    assert len(list_nearby(db, 37.51, 127.01)) == 19
    feed()
    assert links(db)["020"].place_id is None


def test_mass_registration_holds_all(db, feed):
    feed(*(record(str(n)) for n in range(100)))
    assert len(links(db)) == 100
    assert all(item.match_reason == "new-place:blocked" for item in links(db).values())
    assert "대량 변경" in scheduler.latest_snapshot(db).error_summary
    assert not list_nearby(db, 37.51, 127.01)


def test_failure_rolls_back_registration(db, feed, monkeypatch):
    original = register.register_new

    def fail(*args, **kwargs):
        original(*args, **kwargs)
        raise ValueError("injected")

    with monkeypatch.context() as patch:
        patch.setattr(scheduler, "register_new", fail)
        assert feed(record("008")) == "failed"
    assert not links(db)
    assert not list_nearby(db, 37.51, 127.01)
    assert db.scalar(select(PlaceSyncLog.id).where(PlaceSyncLog.mode == "apply")) is None
    feed()
    assert len(list_nearby(db, 37.51, 127.01)) == 1
