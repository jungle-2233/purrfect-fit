"""신규 인허가 등록과 보류 재검사. 수집기가 잠금과 커밋을 담당한다."""

from collections import Counter
from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.place_sync import closure, policy
from app.place_sync.duplicates import place_index
from app.place_sync.match import EvidenceIndex, license_key, phone, signals
from app.place_sync.models import PlaceLicense, PlaceSyncLog
from app.places.models import Place

JOB = "mois-register"
HOLD = "new-place:"


def _reason(key, row, places, peers):
    if row["status"] != "active":
        return "inactive"
    if key[1] == "boarding":
        return "lodging_unverified"
    info = signals(row)
    lat, lon = row.get("latitude"), row.get("longitude")
    if (
        not info["name"]
        or "*" in row["name"]
        or not info["address"]
        or not isinstance(lat, (float, int))
        or not 33 < lat < 38.8
        or not isinstance(lon, (float, int))
        or not 124 < lon < 132
    ):
        return "incomplete"
    # 자동 공개는 수동 검토 목록보다 보수적으로 판단한다.
    # 상호나 유효 전화번호 하나만 겹쳐도 병합하지 않고 다시 검사한다.
    for field in ("name", "phone"):
        value = info[field]
        if value and (
            places.lookup.get((field, value)) or peers.lookup.get((field, value), set()) - {key}
        ):
            return "duplicate"
    return None


def register_new(
    db: Session, run_id: UUID, current: dict, report: dict, *, sync_places: bool = False
) -> tuple[int, str | None]:
    """검증된 수집본의 추가 건과 이 작업이 보류한 미연결 건만 처리한다."""
    added = {license_key(r) for r in report["licenses"] if r["delta"] == "added"}
    links = {
        (item.source, item.license_type, item.management_no): item
        for item in db.scalars(
            select(PlaceLicense).where(PlaceLicense.source == "mois").with_for_update()
        )
    }
    retry = {
        key
        for key, item in links.items()
        if item.match_status == "pending"
        and item.place_id is None
        and (item.match_reason or "").startswith(HOLD)
    }
    records = {license_key(row): row for row in current["licenses"]}
    targets = sorted(
        {k for k in added - links.keys() if records[k]["status"] == "active"}
        | (retry & records.keys())
    )
    if not targets:
        return 0, closure.status_stop_reason(report, links, records, 0) if sync_places else None
    places = place_index(db)
    peers = EvidenceIndex({k: r for k, r in records.items() if r["status"] == "active"})
    reasons = {k: _reason(k, records[k], places, peers) for k in targets}
    new_count = sum(v is None for v in reasons.values())
    blocked = policy.stop_reason(report, new_count=new_count, daily=True)
    if sync_places and not blocked:
        blocked = closure.status_stop_reason(report, links, records, new_count)
    audit = PlaceSyncLog(
        mode="apply",
        status="running",
        started_at=datetime.now(UTC),
        input_manifest={"job": JOB, "snapshotId": str(run_id)},
    )
    db.add(audit)
    counts = Counter()
    created = []
    new_links = []
    for key in targets:
        row = records[key]
        link = links.get(key)
        if link is None:
            link = PlaceLicense(source=key[0], license_type=key[1], management_no=key[2])
            new_links.append(link)
        updated = row.get("sourceUpdatedAt")
        timestamp = datetime.fromisoformat(updated) if updated else None
        if link.source_updated_at and (timestamp is None or timestamp < link.source_updated_at):
            link.match_reason = HOLD + "stale"
            counts["stale"] += 1
            continue
        link.status = row["status"]
        link.raw_status = row.get("rawStatus")
        link.payload_hash = row["payloadHash"]
        link.last_seen_at = audit.started_at
        link.last_seen_run_id = run_id
        link.source_updated_at = timestamp
        reason = reasons[key] or ("blocked" if blocked else None)
        if reason:
            link.match_status = "pending"
            link.match_reason = HOLD + reason
            counts[reason] += 1
            continue
        place_id = uuid4()
        place = Place(
            id=place_id,
            source_key=f"data-go-kr:mois:{place_id}",
            name=row["name"],
            address=row["address"],
            phone=phone(row.get("phone")) or None,
            latitude=row["latitude"],
            longitude=row["longitude"],
            categories=[key[1]],
            is_active=True,
            is_demo=False,
        )
        db.add(place)
        created.append((link, place_id))
        counts["published"] += 1
    # 업체를 먼저 저장한 뒤 외래 키를 연결한다. 최종 커밋은 보고서 저장 후 한 번만 한다.
    db.flush()
    for link, place_id in created:
        link.place_id = place_id
        link.match_status = "matched"
        link.match_reason = JOB
    db.add_all(new_links)
    db.flush()
    audit.input_manifest = {
        **audit.input_manifest,
        "createdPlaceIds": [str(pid) for _, pid in created],
    }
    audit.counts = dict(counts)
    audit.status = "pending_review" if len(created) < len(targets) else "success"
    audit.error_summary = blocked
    audit.finished_at = datetime.now(UTC)
    return len(created), blocked
