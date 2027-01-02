"""직전 수집 이후 추가된 영업 중 인허가의 중복 가능성을 읽기 전용으로 검사한다."""

import argparse
import json
from collections import Counter
from pathlib import Path

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.place_sync.match import EvidenceIndex, Key, signals, snapshot
from app.place_sync.models import PlaceLicense
from app.places.models import Place


def _identity(key: Key) -> dict:
    source, kind, number = key
    return dict(source=source, licenseType=kind, managementNo=number)


def check_duplicates(db: Session, root: Path) -> dict:
    from app.place_sync.guard import load_collections

    log, current, previous = load_collections(db, root)
    records = snapshot(current)
    if previous is None:
        return dict(runId=str(log.id), baseline=True, counts={}, candidates=[])
    prior = snapshot(previous)
    # 업체가 없는 pending·excluded도 재등록 후보로 돌리지 않는다.
    known = set(
        db.execute(
            select(
                PlaceLicense.source, PlaceLicense.license_type, PlaceLicense.management_no
            ).where(PlaceLicense.source == "mois")
        )
    )
    active = {key: row for key, row in records.items() if row["status"] == "active"}
    added = sorted(active.keys() - prior.keys() - known)
    if not added:
        return dict(runId=str(log.id), baseline=False, counts={}, candidates=[])

    existing = place_index(db)
    peers = EvidenceIndex(active)
    candidates = [_candidate(key, active[key], existing, peers) for key in added]
    return dict(
        runId=str(log.id),
        baseline=False,
        counts=dict(Counter(item["action"] for item in candidates)),
        candidates=candidates,
    )


def place_index(db: Session) -> EvidenceIndex:
    # 판매자 업체도 중복 여부만 대조한다. 소유자 정보나 연락처는 출력하지 않는다.
    places = {
        str(row["id"]): row
        for row in db.execute(
            select(
                Place.id,
                Place.name,
                Place.address,
                Place.phone,
                Place.latitude,
                Place.longitude,
                Place.is_active,
                Place.categories,
            ).where(Place.is_demo.is_(False))
        ).mappings()
    }
    return EvidenceIndex(places)


def _candidate(key, row, existing, peers):
    places = existing.records
    matches = [
        dict(
            placeId=place_id,
            isActive=places[place_id]["is_active"],
            categories=places[place_id]["categories"],
            evidence=evidence,
            distanceM=meters,
        )
        for place_id, evidence, meters in existing.matches(row)
    ]
    others = [
        dict(**_identity(other), evidence=evidence, distanceM=meters)
        for other, evidence, meters in peers.matches(row)
        if other != key
    ]
    evidence = signals(row)
    if matches or others:
        action = "duplicate_review"
    elif not evidence["name"] or not (
        evidence["address"]
        or evidence["phone"]
        or (row.get("latitude") is not None and row.get("longitude") is not None)
    ):
        action = "insufficient_evidence"
    else:
        action = "new_candidate"
    return dict(**_identity(key), action=action, places=matches, licenses=others)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    import_models()
    try:
        with Session(engine) as db, db.begin():
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
            report = check_duplicates(db, args.root)
    except (ValueError, OSError, KeyError, TypeError) as exc:
        raise SystemExit(f"신규 인허가 중복 검사 중단: {exc}") from exc
    print(json.dumps(report, ensure_ascii=False, allow_nan=False))


if __name__ == "__main__":
    main()
