"""최근 수집본과 비교 보고서를 현재 업체 정보로 재검증한다."""

import argparse
import json
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.place_sync import policy, scheduler
from app.place_sync.match import compare
from app.place_sync.models import PlaceSyncLog
from app.places.models import Place


def _lock(db: Session) -> None:
    if not db.scalar(text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": scheduler.LOCK}):
        raise ValueError("수집 또는 연결 작업 진행 중")


def _read_collection(root: Path, log: PlaceSyncLog):
    digest = log.input_manifest.get("sha256")
    if not digest or log.finished_at is None:
        raise ValueError("수집본 해시 또는 종료 시각 누락")
    data, _ = scheduler.load_snapshot(root / str(log.id) / "licenses.json", digest)
    if data["counts"] != log.counts["collected"]:
        raise ValueError("수집 이력과 업종별 건수 불일치")
    return data


def load_collections(db: Session, root: Path) -> tuple[PlaceSyncLog, dict, dict | None]:
    """호출한 트랜잭션이 끝날 때까지 수집·연결과 같은 잠금을 유지한다."""
    _lock(db)
    log = db.scalar(
        select(PlaceSyncLog)
        .where(*scheduler.job_filters())
        .order_by(PlaceSyncLog.started_at.desc(), PlaceSyncLog.id.desc())
        .limit(1)
    )
    if log is None or log.status not in ("success", "pending_review"):
        raise ValueError("완료된 수집 이력 없음")
    current = _read_collection(root, log)
    manifest = log.input_manifest
    previous = None
    if manifest["baseline"] is False:
        previous_id = UUID(manifest["previousRunId"])
        prior = db.get(PlaceSyncLog, previous_id)
        if (
            not prior
            or prior.id == log.id
            or prior.mode != "dry_run"
            or prior.input_manifest.get("job") != scheduler.JOB
            or prior.status not in ("success", "pending_review")
            or prior.input_manifest.get("sha256") != manifest.get("previousSha256")
        ):
            raise ValueError("직전 수집 이력 불일치")
        previous = _read_collection(root, prior)
    elif manifest["baseline"] is not True or manifest.get("previousRunId"):
        raise ValueError("최초 수집 여부 불일치")
    return log, current, previous


def _verified(db: Session, root: Path) -> tuple[dict, dict]:
    summary, report, _ = _verify_report(db, root, *load_collections(db, root))
    return summary, report


def _verify_report(db, root, log, current, previous, *, daily=False):
    if log.report_key != f"{log.id}/report.json":
        raise ValueError("비교 보고서 경로 불일치")
    saved = json.loads((root / log.report_key).read_bytes())
    places, blocked = scheduler.read_places(db)
    report = compare(places, current, previous, blocked=blocked)
    report["baseline"] = previous is None
    if report != saved:
        raise ValueError("보고서와 재계산 결과 불일치: 수집 이후 업체·연결 변경 또는 파일 손상")
    counts = {key: report[key] for key in ("deltaCounts", "placeCounts", "licenseCounts")}
    if any(log.counts[key] != value for key, value in counts.items()):
        raise ValueError("실행 이력과 비교 집계 불일치")
    if reason := policy.stop_reason(report, daily=daily):
        raise ValueError(reason)
    if daily and log.error_summary and not log.input_manifest["baseline"]:
        raise ValueError(log.error_summary)
    return {
        "runId": str(log.id),
        "status": log.status,
        "baseline": previous is None,
        **counts,
    }, report, places


def inspect_latest(db: Session, root: Path) -> dict:
    return _verified(db, root)[0]


@dataclass(frozen=True)
class PlaceState:
    """기존 업체의 주소·연락처·좌표 복구에 필요한 값만 담는다."""

    place_id: UUID
    source_key: str
    updated_at: datetime
    address: str | None
    phone: str | None
    latitude: float | None
    longitude: float | None

    @classmethod
    def capture(cls, place: Place):
        if (
            place.is_demo
            or place.store_id is not None
            or not place.is_active
            or not (place.source_key or "").startswith("data-go-kr:")
        ):
            raise ValueError("복구 대상이 아닌 업체")
        return cls(
            place.id,
            place.source_key,
            place.updated_at,
            place.address,
            place.phone,
            place.latitude,
            place.longitude,
        )


def restore_places(db: Session, changes: list[tuple[PlaceState, PlaceState]]) -> None:
    """신뢰한 변경 전후 쌍을 원복한다. 호출자가 트랜잭션을 완료한다."""
    expected = {}
    for before, after in changes:
        if before.place_id != after.place_id or before.source_key != after.source_key:
            raise ValueError("변경 전후 업체 불일치")
        if after.place_id in expected:
            raise ValueError("복구 대상 업체 중복")
        expected[after.place_id] = before, after
    if not expected:
        return
    _lock(db)
    with db.begin_nested():
        query = (
            select(Place)
            .where(Place.id.in_(expected))
            .order_by(Place.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        targets = db.scalars(query).all()
        if len(targets) != len(expected):
            raise ValueError("복구 대상 업체 누락")
        for place in targets:
            before, after = expected[place.id]
            if PlaceState.capture(place) != after:
                raise ValueError("반영 후 업체 정보 변경")
            place.address = before.address
            place.phone = before.phone
            place.latitude = before.latitude
            place.longitude = before.longitude


def _encode(state: PlaceState) -> dict:
    return {
        **asdict(state),
        "place_id": str(state.place_id),
        "updated_at": state.updated_at.isoformat(),
    }


def _decode(data: dict) -> PlaceState:
    return PlaceState(
        **{
            **data,
            "place_id": UUID(data["place_id"]),
            "updated_at": datetime.fromisoformat(data["updated_at"]),
        }
    )


def restore_run(db: Session, run_id: UUID) -> None:
    """호출자가 커밋한다. 보관 기한이 지나면 정리 작업 전에도 복구하지 않는다."""
    _lock(db)
    log = db.get(PlaceSyncLog, run_id, with_for_update=True, populate_existing=True)
    if (
        not log
        or log.mode != "apply"
        or log.status != "success"
        or log.input_manifest.get("job") != policy.APPLY_JOB
        or not log.input_manifest.get("backup")
        or log.input_manifest.get("restoredAt")
        or not log.finished_at
        or log.finished_at <= datetime.now(UTC) - policy.RETENTION
    ):
        raise ValueError("복구 가능한 실행 없음")
    changes = [
        (_decode(row["before"]), _decode(row["after"])) for row in log.input_manifest["backup"]
    ]
    restore_places(db, changes)
    log.input_manifest = {**log.input_manifest, "restoredAt": datetime.now(UTC).isoformat()}


def _update(db, report, plan, targets):
    eligible = policy.eligible_places(report)
    if not plan or any(eligible.get(key) != "change_candidate" for key in plan):
        raise ValueError("반영 대상 불일치")
    allowed = {key: {} for key in plan}
    for row in report["licenses"]:
        key = row["sourceKey"]
        if key in plan and row["matchStatus"] == "matched":
            allowed[key].update(row["changes"])
    if len(targets) != len(plan):
        raise ValueError("반영 업체 누락")
    originals = []
    for place in targets:
        originals.append(PlaceState.capture(place))
        key = place.source_key
        fields = plan[key]
        if not fields or set(fields) - {"address", "phone", "latitude", "longitude"}:
            raise ValueError("반영 필드 오류")
        for field, value in fields.items():
            if allowed[key].get(field) != {"before": getattr(place, field), "after": value}:
                raise ValueError("반영 값 불일치")
            setattr(place, field, value)
    db.flush()
    return [
        {"before": _encode(old), "after": _encode(PlaceState.capture(place))}
        for old, place in zip(originals, targets, strict=True)
    ]


def apply_plan(db: Session, root: Path, run_id: UUID, plan: dict[str, dict]) -> PlaceSyncLog:
    return _apply_plan(db, root, run_id, plan)


def _apply_plan(db, root, run_id, plan, *, automatic=None, commit=True):
    """통합 실행에서는 수집기가 전체 변경과 복구본을 함께 커밋하거나 롤백한다."""
    _lock(db)
    manifest = {"job": policy.APPLY_JOB, "runId": str(run_id)}
    if automatic:
        manifest["refreshMode"] = automatic
    log = PlaceSyncLog(
        mode="apply", status="running", started_at=datetime.now(UTC), input_manifest=manifest
    )
    db.add(log)
    try:
        with db.begin_nested():
            prior = db.scalar(
                select(PlaceSyncLog.id).where(
                    PlaceSyncLog.mode == "apply",
                    PlaceSyncLog.status == "success",
                    PlaceSyncLog.input_manifest["job"].astext == policy.APPLY_JOB,
                    PlaceSyncLog.input_manifest["runId"].astext == str(run_id),
                )
            )
            if prior:
                raise ValueError("이미 반영한 실행")
            # 재계산 도중 반영 대상이 판매자 관리로 바뀌거나 수정되지 않도록 한다.
            targets = db.scalars(
                select(Place)
                .where(Place.source_key.in_(plan))
                .order_by(Place.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            ).all()
            summary, report, _ = _verify_report(
                db, root, *load_collections(db, root), daily=bool(automatic)
            )
            if summary["runId"] != str(run_id):
                raise ValueError("최신 수집 이력 불일치")
            backup = _update(db, report, plan, targets)
            log.input_manifest = {**manifest, "backup": backup}
            log.counts = {"updated": len(backup)}
            log.status = "success"
    except Exception as exc:
        if not commit:
            raise
        log.status = "failed"
        log.error_summary = (
            str(exc)[:200] if isinstance(exc, ValueError) else f"반영 실패 ({type(exc).__name__})"
        )
        log.finished_at = datetime.now(UTC)
        db.commit()
        policy.notify("업체 자동 반영 중단")
        raise
    log.finished_at = datetime.now(UTC)
    if commit:
        db.commit()
    else:
        db.flush()
    return log


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    import_models()
    try:
        with Session(engine) as db, db.begin():
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
            result = inspect_latest(db, args.root)
    except (ValueError, OSError, KeyError, TypeError) as exc:
        raise SystemExit(f"반영 전 검사 중단: {exc}") from exc
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
