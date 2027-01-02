import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select, text

from app.core.db import engine
from app.place_sync import collect, scheduler
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.place_sync.normalize import KST
from app.places.models import Place
from app.seller.models import SellerStore


@pytest.fixture
def feed(monkeypatch):
    monkeypatch.delenv("PLACE_SYNC_DISCORD_WEBHOOK_URL", raising=False)
    records = {}
    for kind in collect.SERVICES:
        monkeypatch.setenv(f"DATA_GO_KR_{kind.upper()}_KEY", "test-only")
        records[kind] = dict(
            MNG_NO="001", BPLC_NM=kind, ROAD_NM_ADDR=kind + " street", SALS_STTS_CD="01"
        )

    def fetch(kind, page, key):
        assert key == "test-only"
        return {
            "response": {
                "header": {"resultCode": "00"},
                "body": {
                    "pageNo": page,
                    "numOfRows": 100,
                    "totalCount": 1,
                    "items": {"item": [records[kind]]},
                },
            }
        }

    monkeypatch.setattr(collect, "fetch", fetch)
    monkeypatch.setattr(scheduler, "JOB", str(uuid4()))
    return records


def logs(db):
    return db.scalars(
        select(PlaceSyncLog).where(*scheduler.job_filters()).order_by(PlaceSyncLog.started_at)
    ).all()


def old_run(db, root, finished, status="failed", mode="dry_run"):
    log = PlaceSyncLog(
        mode=mode,
        status=status,
        started_at=finished,
        finished_at=finished,
        input_manifest={"job": scheduler.JOB},
    )
    db.add(log)
    db.flush()
    folder = root / str(log.id)
    folder.mkdir()
    for name in ("licenses.json", "report.json"):
        (folder / name).write_text("{}")
    log.report_key = f"{log.id}/report.json"
    return log, folder


@pytest.mark.parametrize("days", [6, 7, 29, 30, 89, 90])
def test_retention_boundaries(db, tmp_path, feed, days):
    now = datetime.now(UTC)
    log, folder = old_run(db, tmp_path, now - timedelta(days=days))
    scheduler.cleanup(db, tmp_path, now)
    scheduler.cleanup(db, tmp_path, now)
    assert (folder / "licenses.json").exists() == (days < 7)
    assert (folder / "report.json").exists() == (days < 30)
    assert folder.exists() == (days < 30)
    assert (log in logs(db)) == (days < 90)
    if days < 90:
        assert bool(log.report_key) == (days < 30)


def test_retention_protects_baseline_links_and_unrelated_files(db, tmp_path, feed):
    now = datetime.now(UTC)
    old = now - timedelta(days=100)
    latest, baseline = old_run(db, tmp_path, old, "pending_review")
    linked, folder = old_run(db, tmp_path, old - timedelta(days=1), "success")
    _, applied = old_run(db, tmp_path, old, "success", "apply")
    db.add(
        PlaceLicense(
            source="mois",
            license_type="hospital",
            management_no=str(uuid4()),
            status="active",
            match_status="pending",
            last_seen_at=old,
            last_seen_run_id=linked.id,
            payload_hash="a" * 64,
        )
    )
    (folder / "notes").touch()
    scheduler.cleanup(db, tmp_path, now)
    assert logs(db) == [linked, latest]
    assert (baseline / "licenses.json").exists()
    assert not (baseline / "report.json").exists()
    assert (applied / "report.json").exists()
    assert list(folder.iterdir()) == [folder / "notes"]


def test_wrong_storage_keeps_history(db, tmp_path, feed):
    now = datetime.now(UTC)
    old_run(db, tmp_path, now - timedelta(days=100))
    old_run(db, tmp_path, now, "success")
    scheduler.cleanup(db, tmp_path / "missing", now)
    assert len(logs(db)) == 2


def test_retention_retries_file_errors(db, tmp_path, feed):
    now = datetime.now(UTC)
    log, folder = old_run(db, tmp_path, now - timedelta(days=100))
    path = folder / "licenses.json"
    path.unlink()
    path.mkdir()
    scheduler.cleanup(db, tmp_path, now)
    assert log in logs(db)
    path.rmdir()
    scheduler.cleanup(db, tmp_path, now)
    assert not logs(db)


def test_daily_baseline_and_status_change(db, tmp_path, feed):
    now = datetime.now(UTC) - timedelta(days=2)
    assert scheduler.run(db, tmp_path, now, daily=True) == "success"
    assert scheduler.run(db, tmp_path, now, daily=True) == "already_run"
    (first,) = logs(db)
    assert first.mode == "dry_run" and first.input_manifest["baseline"]
    assert first.counts["deltaCounts"] == {"baseline": 3}
    assert first.finished_at and (tmp_path / first.report_key).is_file()
    report = json.loads((tmp_path / first.report_key).read_bytes())
    assert all(row["previousStatus"] is None for row in report["licenses"])
    assert "new_candidate" not in report["licenseCounts"]

    feed["hospital"]["SALS_STTS_CD"] = "03"
    assert scheduler.run(db, tmp_path, now + timedelta(days=1), daily=True) == "pending_review"
    _, second = logs(db)
    assert second.input_manifest["previousRunId"] == str(first.id)
    assert second.counts["deltaCounts"] == {"unchanged": 2, "status_changed": 1}


def test_failure_and_retry_ignore_incomplete_run(db, tmp_path, feed, monkeypatch):
    now = datetime.now(UTC) - timedelta(hours=2)
    scheduler.run(db, tmp_path, now, daily=False)
    with monkeypatch.context() as patch:

        def fail(*args, **kwargs):
            assert logs(db)[-1].status == "running"
            raise ValueError("private-key-in-url")

        patch.setattr(scheduler, "collect", fail)
        assert scheduler.run(db, tmp_path, now + timedelta(hours=1), daily=False) == "failed"
    feed["boarding"]["BPLC_NM"] = "changed"
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    first, failed, retry = logs(db)
    assert failed.finished_at and not failed.report_key
    assert failed.error_summary == "수집 실패 (ValueError)"
    assert retry.input_manifest["previousRunId"] == str(first.id)
    assert retry.counts["deltaCounts"]["updated"] == 1


def test_corrupt_baseline_stops_comparison(db, tmp_path, feed):
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    (log,) = logs(db)
    (tmp_path / str(log.id) / "licenses.json").write_bytes(b"{}")
    assert scheduler.run(db, tmp_path, datetime.now(UTC), daily=False) == "failed"
    assert logs(db)[-1].error_summary == "기준 파일 확인 실패 (ValueError)"


def test_scheduler_protects_places_and_licenses(db, tmp_path, feed, monkeypatch):
    alerts = []
    monkeypatch.setattr(scheduler.policy, "notify", alerts.append)
    store = SellerStore(store_name="seller")
    db.add(store)
    db.flush()
    original = Place(
        source_key="data-go-kr:one", name="old", categories=["grooming"], is_active=True
    )
    seller = Place(
        source_key="data-go-kr:seller", name="seller", categories=["hospital"], store_id=store.id
    )
    seed = PlaceSyncLog(mode="apply", status="success", started_at=datetime.now(UTC))
    db.add_all(
        [
            original,
            seller,
            seed,
            Place(source_key="data-go-kr:demo", name="demo", categories=["hotel"], is_demo=True),
            Place(name="other", categories=["hotel"]),
        ]
    )
    db.flush()
    for place, kind in ((original, "grooming"), (seller, "hospital")):
        db.add(
            PlaceLicense(
                place_id=place.id,
                source="mois",
                license_type=kind,
                management_no="001",
                match_status="matched",
                status="active",
                last_seen_at=seed.started_at,
                last_seen_run_id=seed.id,
                payload_hash="x",
            )
        )
    db.commit()
    stamp = original.updated_at
    assert scheduler.run(db, tmp_path, datetime.now(UTC), daily=False) == "pending_review"
    (log,) = logs(db)
    assert log.counts["placeCounts"] == {"change_candidate": 1}
    assert alerts == [log.error_summary]
    assert "대량 변경 1/1" in log.error_summary
    report = json.loads((tmp_path / log.report_key).read_bytes())
    assert report["licenseCounts"]["excluded"] == 1
    assert original.name == "old" and original.updated_at == stamp
    query = select(PlaceLicense).where(PlaceLicense.last_seen_run_id == seed.id)
    assert len(db.scalars(query).all()) == 2


def test_interrupted_run_is_closed(db, tmp_path, feed):
    interrupted = PlaceSyncLog(
        mode="dry_run",
        status="running",
        started_at=datetime.now(UTC) - timedelta(hours=1),
        input_manifest={"job": scheduler.JOB},
    )
    db.add(interrupted)
    db.commit()
    scheduler.run(db, tmp_path, datetime.now(UTC), daily=False)
    assert interrupted.status == "failed" and interrupted.finished_at


def test_concurrent_execution_is_skipped(tmp_path):
    with engine.begin() as conn:
        conn.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": scheduler.LOCK})
        assert scheduler.execute(tmp_path, daily=True) == "busy"
    assert not list(tmp_path.iterdir())


def test_next_run_uses_korean_time():
    before = datetime(2027, 1, 1, 17, 59, tzinfo=UTC)
    due = datetime(2027, 1, 2, 3, tzinfo=KST)
    assert scheduler.next_run(before, 3) == due
    assert scheduler.next_run(due, 3) == due + timedelta(days=1)


def test_reporting_failure_is_not_a_baseline(db, tmp_path, feed, monkeypatch):
    def fail(*args, **kwargs):
        raise OSError("disk full")

    with monkeypatch.context() as patch:
        patch.setattr(scheduler, "compare", fail)
        assert scheduler.run(db, tmp_path, datetime.now(UTC), daily=True) == "failed"
    assert scheduler.run(db, tmp_path, datetime.now(UTC), daily=False) == "success"
    failed, retry = logs(db)
    assert failed.error_summary == "비교 실패 (OSError)"
    assert retry.input_manifest["baseline"]
