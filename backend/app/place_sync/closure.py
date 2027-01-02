"""Apply verified license status changes to public trial reservations."""

from collections import Counter, defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select, tuple_
from sqlalchemy.orm import Session

from app.place_sync import policy
from app.place_sync.match import license_key, signals
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.reservations.notifications import notify_license_unavailable

CLOSED = {"closed", "suspended"}
LICENSE_TYPES = {"grooming": "grooming", "hotel": "boarding", "hospital": "hospital"}


def license_is_closed(statuses: Sequence[str]) -> bool:
    return bool(statuses) and set(statuses) <= CLOSED


def ensure_license_available(db: Session, place: Place, service_type: str) -> None:
    if place.is_demo or place.store_id is not None or service_type not in LICENSE_TYPES:
        return
    statuses = db.scalars(
        select(PlaceLicense.status).where(
            PlaceLicense.place_id == place.id,
            PlaceLicense.source == "mois",
            PlaceLicense.match_status == "matched",
            PlaceLicense.license_type == LICENSE_TYPES[service_type],
        )
    ).all()
    if license_is_closed(statuses):
        raise HTTPException(409, "해당 업종의 휴업 또는 폐업으로 예약할 수 없어요.")


def status_stop_reason(report, links, records, new_count):
    """일반 정보 비교에서 검토 대상으로 빠진 휴폐업도 업체별로 한 번만 센다."""
    targets = set()
    changed = set()
    for row in report["licenses"]:
        if row["matchStatus"] != "matched":
            continue
        key = row["sourceKey"]
        targets.add(key)
        identity = license_key(row)
        record = records.get(identity)
        if not record or record["status"] not in CLOSED | {"active"}:
            continue
        link = links[identity]
        if link.status != record["status"]:
            if row["action"] == "stale_review":
                return "인허가 상태 갱신 시각 역전"
            changed.add(key)
    if not changed:
        return None
    changed.update(policy.daily_changes(report, policy.eligible_places(report)))
    total = len(targets) + new_count
    count = len(changed) + new_count
    if count >= 100 or count * 20 >= total:
        return f"영업 상태 포함 대량 변경 {count}/{total}곳, 수동 검토 필요"
    return None


def _possibly_reissued(db: Session, report, records, places, licenses):
    """Find same-kind operating licenses with enough evidence to defer closure."""
    pending = {
        (source, kind, number): place_id
        for source, kind, number, place_id in db.execute(
            select(
                PlaceLicense.source,
                PlaceLicense.license_type,
                PlaceLicense.management_no,
                PlaceLicense.place_id,
            ).where(
                PlaceLicense.source == "mois",
                PlaceLicense.match_status == "pending",
            )
        )
    }
    # A collection-only run can see the replacement before registration has saved a pending row.
    for row in report["licenses"]:
        if row["delta"] == "added" and row["matchStatus"] is None:
            pending.setdefault(license_key(row), None)
    evidence = set()
    linked = set()
    for identity, place_id in pending.items():
        row = records.get(identity)
        if row is None or row["status"] != "active":
            continue
        if place_id is not None:
            linked.add((place_id, identity[1]))
            continue
        info = signals(row)
        if info["name"]:
            evidence.update(
                (identity[1], info["name"], field, info[field])
                for field in ("address", "phone")
                if info[field]
            )

    groups = defaultdict(list)
    for license in licenses:
        identity = (license.source, license.license_type, license.management_no)
        record = records.get(identity)
        status = record["status"] if record else None
        groups[license.place_id, license.license_type].append(
            status if status in CLOSED | {"active"} else license.status
        )

    by_id = {place.id: place for place in places}
    review = set()
    for (place_id, kind), statuses in groups.items():
        if not license_is_closed(statuses):
            continue
        if (place_id, kind) in linked:
            review.add((place_id, kind))
            continue
        place = by_id[place_id]
        info = signals({"name": place.name, "address": place.address, "phone": place.phone})
        if any(
            (kind, info["name"], field, info[field]) in evidence for field in ("address", "phone")
        ):
            review.add((place_id, kind))
    return review


def apply_statuses(db: Session, root: Path, run_id: UUID) -> dict:
    """Apply one explicitly approved snapshot in the caller's transaction."""
    from app.place_sync.guard import _verify_report, load_collections
    from app.place_sync.match import snapshot

    log, current, previous = load_collections(db, root)
    if log.id != run_id:
        raise ValueError("승인한 수집본이 최신 수집본과 다릅니다.")
    _, report, _ = _verify_report(
        db, root, log, current, previous, daily=bool(log.input_manifest.get("syncPlaces"))
    )
    records = snapshot(current)
    places = db.scalars(
        select(Place)
        .where(
            Place.store_id.is_(None),
            Place.is_demo.is_(False),
            Place.source_key.startswith("data-go-kr:"),
            Place.id.in_(
                select(PlaceLicense.place_id).where(
                    PlaceLicense.source == "mois", PlaceLicense.match_status == "matched"
                )
            ),
        )
        .order_by(Place.id)
        .with_for_update()
    ).all()
    place_ids = [place.id for place in places]
    licenses = db.scalars(
        select(PlaceLicense)
        .where(
            PlaceLicense.place_id.in_(place_ids),
            PlaceLicense.source == "mois",
            PlaceLicense.match_status == "matched",
        )
        .order_by(PlaceLicense.id)
        .with_for_update()
    ).all()
    review = _possibly_reissued(db, report, records, places, licenses)
    groups = {}
    counts = Counter()
    for license in licenses:
        if (license.place_id, license.license_type) in review:
            continue
        record = records.get((license.source, license.license_type, license.management_no))
        if (
            record
            and record["status"] in CLOSED | {"active"}
            and license.status != record["status"]
        ):
            license.status = record["status"]
            counts["license_updates"] += 1
        groups.setdefault((license.place_id, license.license_type), []).append(license.status)

    closed_services = [
        (place_id, service_type)
        for (place_id, license_type), statuses in groups.items()
        for service_type, expected in LICENSE_TYPES.items()
        if license_type == expected and license_is_closed(statuses)
    ]
    now = datetime.now(UTC)
    if closed_services:
        reservations = db.scalars(
            select(Reservation)
            .join(PlaceService, PlaceService.id == Reservation.service_id)
            .where(
                tuple_(PlaceService.place_id, PlaceService.service_type).in_(closed_services),
                Reservation.status.in_(("pending", "confirmed")),
                Reservation.start_at > now,
            )
            .order_by(Reservation.id)
            .with_for_update(of=Reservation)
            .execution_options(populate_existing=True)
        ).all()
        for row in reservations:
            if row.start_at <= datetime.now(UTC):
                continue
            if notify_license_unavailable(db, row):
                counts["notified"] += 1
    result = {"license_updates": counts["license_updates"], "notified": counts["notified"]}
    if review:
        result["reissue_review"] = len(review)
    if any(result.values()):
        db.add(
            PlaceSyncLog(
                mode="apply",
                status="pending_review" if review else "success",
                started_at=now,
                finished_at=datetime.now(UTC),
                input_manifest={
                    "job": "mois-license-status",
                    "snapshotId": str(run_id),
                    "reissueReview": [
                        {"placeId": str(place_id), "licenseType": kind}
                        for place_id, kind in sorted(review)
                    ],
                },
                counts=result,
            )
        )
    return result


def main() -> None:
    from argparse import ArgumentParser

    from app.core.db import engine, import_models

    parser = ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--apply", required=True, type=UUID)
    args = parser.parse_args()
    import_models()
    with Session(engine) as db, db.begin():
        counts = apply_statuses(db, args.root, args.apply)
    print(counts)


if __name__ == "__main__":
    main()
