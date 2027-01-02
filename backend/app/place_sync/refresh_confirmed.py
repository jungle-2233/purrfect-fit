"""확정된 인허가의 주소·전화·좌표를 비교하고 검토한 변경만 반영한다."""

import argparse
import json
from collections import defaultdict
from pathlib import Path
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.place_sync import guard, policy
from app.place_sync.models import PlaceSyncLog
from app.places.models import Place

Field = Literal["address", "phone", "latitude", "longitude"]
FIELDS = frozenset(("address", "phone", "latitude", "longitude"))


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)
    before: str | float | None
    after: str | float


class ReviewedPlan(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    run_id: UUID
    changes: dict[str, dict[Field, Change]]

    @model_validator(mode="after")
    def check_fields(self):
        for fields in self.changes.values():
            if not fields:
                raise ValueError("업체별 반영 필드가 필요합니다.")
            for field, change in fields.items():
                kind = str if field in ("address", "phone") else float
                if not isinstance(change.after, kind) or (
                    change.before is not None and not isinstance(change.before, kind)
                ):
                    raise ValueError(f"반영 값 형식 오류: {field}")
        return self


def preview(db: Session, root: Path) -> tuple[ReviewedPlan, dict[str, str]]:
    summary, report = guard._verified(db, root)
    grouped = defaultdict(list)
    for row in report["licenses"]:
        if row["matchStatus"] == "matched":
            grouped[row["sourceKey"]].append(row)

    eligible = policy.eligible_places(report)
    candidates = {}
    review = {}
    for key, links in grouped.items():
        if any("name" in row["changes"] for row in links):
            review[key] = "상호 변경"
            continue
        if key not in eligible:
            review[key] = "업종·영업·공개 상태 또는 연결 근거 확인"
            continue
        fields = {}
        for field in sorted(FIELDS):
            changes = [row["changes"][field] for row in links if field in row["changes"]]
            if changes:
                fields[field] = Change.model_validate(changes[0])
        if fields:
            candidates[key] = fields
    return ReviewedPlan(run_id=UUID(summary["runId"]), changes=candidates), review


def _replay(db: Session, log: PlaceSyncLog, plan: ReviewedPlan | None) -> dict:
    backup = log.input_manifest.get("backup")
    if not backup or log.input_manifest.get("restoredAt"):
        raise ValueError("이미 반영된 실행의 복구본이 없거나 원복되었습니다.")
    recorded = {}
    for entry in backup:
        before, after = entry["before"], entry["after"]
        fields = {
            field: Change(before=before[field], after=after[field])
            for field in FIELDS
            if before[field] != after[field]
        }
        recorded[before["source_key"]] = fields
    if plan is not None and recorded != plan.changes:
        raise ValueError("이미 반영한 실행의 검토 내용과 다릅니다.")
    targets = {
        place.source_key: place for place in db.scalars(
            select(Place)
            .where(Place.source_key.in_(recorded))
            .order_by(Place.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    }
    for entry in backup:
        after = guard._decode(entry["after"])
        target = targets.get(after.source_key)
        if target is None or guard.PlaceState.capture(target) != after:
            raise ValueError("반영 후 업체 정보 변경")
    return {"updated": 0, "auditId": str(log.id)}


def apply_reviewed(db: Session, root: Path, plan: ReviewedPlan) -> dict:
    """검토한 변경 전후 값과 최신 수집 보고서가 일치할 때만 반영한다."""
    guard._lock(db)
    prior = db.scalar(
        select(PlaceSyncLog).where(
            PlaceSyncLog.mode == "apply",
            PlaceSyncLog.status == "success",
            PlaceSyncLog.input_manifest["job"].astext == policy.APPLY_JOB,
            PlaceSyncLog.input_manifest["runId"].astext == str(plan.run_id),
        )
    )
    if prior:
        return _replay(db, prior, plan)
    current, _ = preview(db, root)
    if plan.run_id != current.run_id:
        raise ValueError("최신 수집 이력 불일치")
    for key, fields in plan.changes.items():
        available = current.changes.get(key, {})
        if any(available.get(field) != change for field, change in fields.items()):
            raise ValueError(f"확정된 연결의 변경 전후 값과 다릅니다: {key}")
        coordinate_fields = {"latitude", "longitude"}
        if fields.keys() & coordinate_fields and (
            fields.keys() & coordinate_fields != available.keys() & coordinate_fields
        ):
            raise ValueError(f"변경된 좌표 성분은 함께 검토해야 합니다: {key}")
    if not plan.changes:
        return {"updated": 0, "auditId": None}
    values = {
        key: {field: change.after for field, change in fields.items()}
        for key, fields in plan.changes.items()
    }
    log = guard.apply_plan(db, root, plan.run_id, values)
    return {**log.counts, "auditId": str(log.id)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="정기 수집본 보관 경로")
    operation = parser.add_mutually_exclusive_group()
    operation.add_argument("--apply", type=Path, help="검토한 plan JSON")
    operation.add_argument("--restore", type=UUID, help="반영 실행 ID")
    args = parser.parse_args()
    import_models()
    try:
        with Session(engine) as db:
            if args.apply:
                plan = ReviewedPlan.model_validate_json(args.apply.read_bytes())
                result = apply_reviewed(db, args.root, plan)
            elif args.restore:
                guard.restore_run(db, args.restore)
                db.commit()
                result = {"restored": str(args.restore)}
            else:
                plan, review = preview(db, args.root)
                result = {"plan": plan.model_dump(mode="json"), "review": review}
    except (ValueError, OSError, KeyError, TypeError) as exc:
        raise SystemExit(f"업체 갱신 중단: {exc}") from exc
    print(json.dumps(result, ensure_ascii=False, allow_nan=False))


if __name__ == "__main__":
    main()
