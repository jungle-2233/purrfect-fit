"""최신 수집본에서 검토할 최초 연결만 만든다. 기본 실행은 조회 전용이다."""

import argparse
import hashlib
import json
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.place_sync import scheduler
from app.place_sync.match import compare, license_key, snapshot
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.places.models import Place

SAFE = {"unchanged", "change_candidate"}


def candidates(report, existing):
    eligible = {p["sourceKey"] for p in report["places"] if p["action"] in SAFE}
    rejected = set()
    rows = []
    for row in report["licenses"]:
        key = row["sourceKey"]
        if key not in eligible or row["action"] not in SAFE:
            continue
        hits = row["candidates"]
        if license_key(row) in existing or len(hits) != 1:
            rejected.add(key)
            continue
        evidence = set(hits[0]["evidence"])
        # 상호와 거리만 같은 경우, 겸업 중 일부만 확실한 경우도 보류한다.
        if "name" not in evidence or not evidence.intersection({"address", "phone"}):
            rejected.add(key)
            continue
        rows.append((license_key(row), key, ",".join(sorted(evidence))))
    return sorted(row for row in rows if row[1] not in rejected)


def link(db: Session, root: Path, approval: str | None = None):
    if not db.scalar(text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": scheduler.LOCK}):
        raise ValueError("수집 또는 연결 작업 진행 중")
    log = scheduler.latest_snapshot(db)
    if not log:
        raise ValueError("완료된 수집 이력 없음")
    manifest = log.input_manifest
    current, digest = scheduler.load_snapshot(
        root / str(log.id) / "licenses.json", manifest["sha256"]
    )
    if not manifest["sha256"] or current["counts"] != log.counts["collected"]:
        raise ValueError("수집본 검증 실패")
    previous = None
    if not manifest["baseline"]:
        prior_id = UUID(manifest["previousRunId"])
        if not manifest.get("previousSha256"):
            raise ValueError("직전 수집본 해시 누락")
        previous, _ = scheduler.load_snapshot(
            root / str(prior_id) / "licenses.json", manifest["previousSha256"]
        )
    places, blocked = scheduler.read_places(db)
    report = compare(places, current, previous, blocked=blocked)
    existing = set(
        db.execute(
            select(PlaceLicense.source, PlaceLicense.license_type, PlaceLicense.management_no)
        )
    )
    rows = candidates(report, existing)
    keys = {key for _, key, _ in rows}
    query = select(Place.source_key, Place.id).where(Place.source_key.in_(keys))
    if approval:
        query = query.with_for_update()
    ids = dict(db.execute(query).all())
    plan = [(identity, key, str(ids[key]), reason) for identity, key, reason in rows]
    receipt = hashlib.sha256(json.dumps([str(log.id), digest, plan]).encode()).hexdigest()
    summary = dict(
        runId=str(log.id),
        places=len(keys),
        licenses=len(rows),
        byKind=dict(Counter(x[0][1] for x in rows)),
        receipt=receipt,
    )
    if approval is None:
        return summary
    if approval != receipt:
        raise ValueError("연결 대상 변경 또는 승인값 불일치")
    if not rows:
        return {**summary, "applied": 0}
    records = snapshot(current)
    now = datetime.now(UTC)
    audit = PlaceSyncLog(
        mode="apply",
        status="pending_review",
        started_at=now,
        input_manifest={"job": "mois-link", "receipt": receipt, "snapshotId": str(log.id)},
        counts=summary,
    )
    db.add(audit)
    db.flush()
    for identity, key, reason in rows:
        row = records[identity]
        updated = row.get("sourceUpdatedAt")
        db.add(
            PlaceLicense(
                place_id=ids[key],
                source=identity[0],
                license_type=identity[1],
                management_no=identity[2],
                status=row["status"],
                raw_status=row["rawStatus"],
                match_status="pending",
                match_reason=reason,
                source_updated_at=datetime.fromisoformat(updated) if updated else None,
                last_seen_at=log.finished_at,
                last_seen_run_id=log.id,
                payload_hash=row["payloadHash"],
            )
        )
    db.flush()
    audit.finished_at = datetime.now(UTC)
    return {**summary, "applied": len(rows), "auditId": str(audit.id)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--apply", metavar="RECEIPT")
    args = parser.parse_args()
    import_models()
    with Session(engine) as db, db.begin():
        db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"))
        if args.apply is None:
            db.execute(text("SET TRANSACTION READ ONLY"))
        result = link(db, args.root, args.apply)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
