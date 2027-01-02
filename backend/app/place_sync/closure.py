"""Apply verified license status changes to public trial reservations."""

from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select, tuple_
from sqlalchemy.orm import Session

from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.places.models import Place, PlaceService
from app.reservations.models import Reservation
from app.reservations.notifications import LICENSE_UNAVAILABLE, notify_reservation

CLOSED = {"closed", "suspended"}
LICENSE_TYPES = {"grooming": "grooming", "hotel": "boarding"}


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
    if statuses and set(statuses) <= CLOSED:
        raise HTTPException(409, "해당 업종의 휴업 또는 폐업으로 예약할 수 없어요.")


def apply_statuses(db: Session, root: Path, run_id: UUID) -> dict:
    """Apply one explicitly approved snapshot in the caller's transaction."""
    from app.place_sync.guard import _read_collection, _verified
    from app.place_sync.match import snapshot

    summary, _ = _verified(db, root)
    if summary["runId"] != str(run_id):
        raise ValueError("승인한 수집본이 최신 수집본과 다릅니다.")
    log = db.get(PlaceSyncLog, run_id)
    records = snapshot(_read_collection(root, log))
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
    groups = {}
    counts = Counter()
    for license in licenses:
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
        if license_type == expected and set(statuses) <= CLOSED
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
            row.status = "canceled"
            row.canceled_by = "system"
            row.canceled_at = datetime.now(UTC)
            row.cancellation_reason = LICENSE_UNAVAILABLE
            notify_reservation(db, row)
            counts["canceled"] += 1
    result = {"license_updates": counts["license_updates"], "canceled": counts["canceled"]}
    if any(result.values()):
        db.add(
            PlaceSyncLog(
                mode="apply",
                status="success",
                started_at=now,
                finished_at=datetime.now(UTC),
                input_manifest={"job": "mois-license-status", "snapshotId": str(run_id)},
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
