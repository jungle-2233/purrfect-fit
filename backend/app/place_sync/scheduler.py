"""행안부 인허가 수집·비교와 선택적 신규 업체 등록. 웹 서버와 별도로 실행한다."""

import argparse
import hashlib
import json
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.place_sync import closure, policy
from app.place_sync.collect import Keys, collect
from app.place_sync.match import compare
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.place_sync.normalize import KST
from app.place_sync.register import register_new
from app.places.models import Place

JOB = "mois-daily"
LOCK = 0x504C414345


def job_filters():
    return PlaceSyncLog.mode == "dry_run", PlaceSyncLog.input_manifest["job"].astext == JOB


def read_places(db: Session):
    places = {}
    for place in db.scalars(
        select(Place).where(
            Place.source_key.startswith("data-go-kr:"),
            Place.store_id.is_(None),
            Place.is_demo.is_(False),
        )
    ):
        places[place.id] = dict(
            sourceKey=place.source_key,
            name=place.name,
            address=place.address,
            phone=place.phone,
            latitude=place.latitude,
            longitude=place.longitude,
            categories=place.categories,
            isActive=place.is_active,
            licenses=[],
        )
    blocked = set()
    for link in db.scalars(select(PlaceLicense).where(PlaceLicense.source == "mois")):
        if link.place_id in places:
            places[link.place_id]["licenses"].append(
                dict(
                    source=link.source,
                    licenseType=link.license_type,
                    managementNo=link.management_no,
                    matchStatus=link.match_status,
                )
            )
        elif link.place_id is not None or link.match_status == "excluded":
            # 판매자 소유 등 비교 범위 밖의 인허가가 다른 업체로 다시 연결되지 않게 한다.
            blocked.add((link.source, link.license_type, link.management_no))
    return list(places.values()), blocked


def load_snapshot(path: Path, expected: str | None = None):
    data = path.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if expected is not None and expected != digest:
        raise ValueError("직전 수집본 손상")
    return json.loads(data), digest


def latest_snapshot(db: Session) -> PlaceSyncLog | None:
    return db.scalar(
        select(PlaceSyncLog)
        .where(*job_filters(), PlaceSyncLog.status.in_(("success", "pending_review")))
        .order_by(PlaceSyncLog.started_at.desc(), PlaceSyncLog.id.desc())
        .limit(1)
    )


def cleanup(db: Session, root: Path, now: datetime) -> None:
    policy.expire_backups(db, now)
    db.commit()
    # 실패가 오래 이어져도 다음 비교에 필요한 마지막 정상 수집본은 남긴다.
    latest = latest_snapshot(db)
    if latest and not (root / str(latest.id) / "licenses.json").is_file():
        print("정리 제외: 영속 경로의 기준 파일 누락", flush=True)
        return
    referenced = select(PlaceLicense.id).where(PlaceLicense.last_seen_run_id == PlaceSyncLog.id)
    expired = select(PlaceSyncLog, referenced.exists()).where(
        *job_filters(),
        PlaceSyncLog.status != "running",
        PlaceSyncLog.finished_at <= now - timedelta(days=7),
    )
    for log, linked in db.execute(expired):
        folder = root / str(log.id)
        keep = latest is not None and log.id == latest.id
        try:
            if folder.is_symlink() or folder.is_junction():
                print(f"정리 제외: 링크 경로 {log.id}", flush=True)
                continue
            if not keep:
                (folder / "licenses.json").unlink(missing_ok=True)
            if log.finished_at <= now - timedelta(days=30):
                (folder / "report.json").unlink(missing_ok=True)
                log.report_key = None
                if folder.exists() and not any(folder.iterdir()):
                    folder.rmdir()
        except OSError as exc:
            print(f"파일 정리 실패 {log.id} ({type(exc).__name__})", flush=True)
            continue
        if not keep and not linked and log.finished_at <= now - timedelta(days=90):
            db.delete(log)
    db.commit()


def _notify(reason: str) -> None:
    # 알림 장애가 이미 확정된 DB 결과를 바꾸거나 재시도를 유발하지 않도록 한다.
    try:
        policy.notify(reason)
    except Exception as exc:  # noqa: BLE001
        print(f"수집 알림 전송 실패 ({type(exc).__name__})", flush=True)


def run(
    db: Session,
    root: Path,
    now: datetime,
    *,
    daily: bool,
    register: bool = False,
    sync_places: bool = False,
) -> str:
    # 전용 잠금을 획득한 뒤에만 호출한다. 강제 종료로 남은 실행을 정리한다.
    interrupted = db.execute(
        update(PlaceSyncLog)
        .where(*job_filters(), PlaceSyncLog.status == "running")
        .values(status="failed", finished_at=now, error_summary="실행 중단")
    )
    day = now.astimezone(KST).date().isoformat()
    if interrupted.rowcount:
        _notify("이전 수집 실행 중단")
    if daily and db.scalar(
        select(PlaceSyncLog.id).where(
            *job_filters(), PlaceSyncLog.input_manifest["scheduledDay"].astext == day
        )
    ):
        db.commit()
        return "already_run"

    previous = latest_snapshot(db)
    manifest = {"job": JOB, "scheduledDay": day if daily else None}
    if sync_places:
        manifest["syncPlaces"] = True
        last = db.scalar(
            select(PlaceSyncLog)
            .where(*job_filters())
            .order_by(PlaceSyncLog.started_at.desc(), PlaceSyncLog.id.desc())
            .limit(1)
            .execution_options(populate_existing=True)
        )
        if last and last.status == "failed" and last.input_manifest.get("syncPlaces"):
            manifest["retryOf"] = str(last.id)
    if previous:
        manifest["previousRunId"] = str(previous.id)
        manifest["previousSha256"] = previous.input_manifest.get("sha256")
    log = PlaceSyncLog(mode="dry_run", status="running", started_at=now, input_manifest=manifest)
    db.add(log)
    db.flush()
    run_id = log.id
    db.commit()

    stage = "기준 파일 확인"
    try:
        prior = None
        if previous:
            if not manifest["previousSha256"]:
                raise ValueError("직전 수집본 해시 누락")
            prior, _ = load_snapshot(
                root / manifest["previousRunId"] / "licenses.json", manifest["previousSha256"]
            )
        stage = "수집"
        folder = root / str(run_id)
        folder.mkdir(mode=0o700, parents=True)
        path = folder / "licenses.json"
        counts = collect(path, Keys())
        current, digest = load_snapshot(path)
        if current["counts"] != counts:
            raise ValueError("수집 건수 불일치")
        stage = "업체 조회"
        places, blocked = read_places(db)
        db.commit()
        stage = "비교"
        result = compare(places, current, prior, blocked=blocked)
        registration_stop = None
        created = 0
        if (register or sync_places) and prior is not None:
            stage = "신규 업체 등록"
            created, registration_stop = register_new(
                db, run_id, current, result, sync_places=sync_places
            )
            if created:
                # 반영 후 guard에서 재계산해도 같은 결과가 나오도록 최종 상태를 기록한다.
                places, blocked = read_places(db)
                result = compare(places, current, prior, blocked=blocked)
        result["baseline"] = prior is None
        stage = "보고서 저장"
        report = folder / "report.json"
        with report.open("x", encoding="utf-8") as stream:
            json.dump(result, stream, ensure_ascii=False, allow_nan=False)
        log.report_key = report.relative_to(root).as_posix()
        log.input_manifest = {**manifest, "sha256": digest, "baseline": prior is None}
        log.counts = {
            "collected": counts,
            **{k: result[k] for k in ("deltaCounts", "placeCounts", "licenseCounts")},
        }
        review = any(result["placeCounts"].get(k) for k in ("change_candidate", "review"))
        # 누락은 아래 stop_reason에서 인허가별 제외 여부까지 확인한다.
        changed = any(
            k not in ("unchanged", "baseline") and k not in policy.MISSING_DELTAS
            for k in result["deltaCounts"]
        )
        reason = registration_stop or policy.stop_reason(result, daily=prior is not None)
        log.error_summary = reason
        log.status = "pending_review" if reason or review or changed else "success"
        log.finished_at = datetime.now(UTC)
        if sync_places and prior is not None and not reason:
            # 같은 연결에서 최종 보고서를 다시 검증한다. 실패하면 신규 등록도 함께 되돌린다.
            stage = "인허가 상태 반영"
            db.flush()
            counts = closure.apply_statuses(db, root, run_id)
            stage = "기존 업체 정보 갱신"
            from app.place_sync import auto_refresh

            db.flush()
            refresh = auto_refresh.run(db, root, apply=True, scheduled_run_id=run_id)
            held = refresh.get("review", {})
            log.input_manifest = {
                **log.input_manifest,
                "refreshAuditId": refresh.get("auditId"),
                "refreshReview": held,
            }
            log.counts = {
                **log.counts,
                "placeSync": {"published": created, **counts},
                "refresh": {"updated": refresh["updated"], "review": len(held)},
            }
            if held or counts.get("reissue_review"):
                log.status = "pending_review"
            log.finished_at = datetime.now(UTC)
        stage = "최종 저장"
        status = log.status
        db.commit()
    except Exception as exc:  # noqa: BLE001
        # 예외 본문에는 요청 URL이나 인증키가 포함될 수 있다.
        db.rollback()
        failed = db.execute(
            update(PlaceSyncLog)
            .where(PlaceSyncLog.id == run_id, PlaceSyncLog.status == "running")
            .values(
                status="failed",
                finished_at=datetime.now(UTC),
                error_summary=f"{stage} 실패 ({type(exc).__name__})",
            )
        )
        if not failed.rowcount:
            # 커밋은 성공했지만 응답이 끊긴 경우 DB의 확정 상태를 우선한다.
            saved = db.get(PlaceSyncLog, run_id, populate_existing=True)
            if saved and saved.status in ("success", "pending_review"):
                if saved.error_summary:
                    _notify(saved.error_summary)
                return saved.status
        db.commit()
        _notify(f"{stage} 실패")
        return "failed"
    if reason:
        _notify(reason)
    return status


def execute(root: Path, *, daily: bool, register: bool = False, sync_places: bool = False) -> str:
    # 수집 중에는 트랜잭션을 열지 않고 같은 PostgreSQL 세션에서 잠금만 유지한다.
    with engine.connect() as conn:
        try:
            if not conn.scalar(text("SELECT pg_try_advisory_lock(:key)"), {"key": LOCK}):
                return "busy"
            conn.commit()
            with Session(conn, expire_on_commit=False) as db:
                status = run(
                    db,
                    root,
                    datetime.now(UTC),
                    daily=daily,
                    register=register,
                    sync_places=sync_places,
                )
                if status != "already_run":
                    try:
                        cleanup(db, root, datetime.now(UTC))
                    except Exception as exc:  # noqa: BLE001
                        db.rollback()
                        print(f"보관 기간 정리 실패 ({type(exc).__name__})", flush=True)
                return status
        finally:
            # 세션 잠금을 풀에 반환하지 않는다.
            conn.invalidate()


def next_run(now: datetime, hour: int) -> datetime:
    local = now.astimezone(KST)
    today = local.replace(hour=hour, minute=0, second=0, microsecond=0)
    return today if local < today else today + timedelta(days=1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="수집본과 보고서를 보관할 영속 경로")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--once", action="store_true", help="수동 실행 또는 재시도")
    mode.add_argument("--daily", action="store_true", help="매일 KST 지정 시각 실행")
    parser.add_argument("--hour", type=int, choices=range(24), default=3)
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument(
        "--register-new", action="store_true", help="신규 업체 자동 공개 및 보류 재검사"
    )
    actions.add_argument(
        "--sync-places",
        action="store_true",
        help="신규 등록·재검사, 휴폐업·재개업 및 기존 업체 정보 갱신",
    )
    args = parser.parse_args()
    options = {"register": args.register_new, "sync_places": args.sync_places}
    import_models()
    if args.once:
        status = execute(args.root, daily=False, **options)
        print(status)
        raise SystemExit(1 if status in ("busy", "failed") else 0)

    while True:
        now = datetime.now(KST)
        if now.hour >= args.hour:
            try:
                status = execute(args.root, daily=True, **options)
            except Exception as exc:  # noqa: BLE001
                print(f"DB 연결 또는 이력 저장 실패 ({type(exc).__name__})", flush=True)
                _notify("수집 DB 연결 또는 이력 저장 실패")
                time.sleep(60)
                continue
            print(status, flush=True)
            if status == "busy":
                time.sleep(60)
                continue
        time.sleep(max(1, (next_run(now, args.hour) - datetime.now(KST)).total_seconds()))


if __name__ == "__main__":
    main()
