"""직전 수집 이후 변경된 확정 업체만 갱신한다. 기본 동작은 미리보기다."""

import argparse
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import engine, import_models
from app.place_sync import guard, match, policy
from app.place_sync.models import PlaceSyncLog
from app.place_sync.refresh_confirmed import FIELDS, _replay
from app.places.models import Place

COORDS = {"latitude", "longitude"}


def road(address):
    if not address or "*" in address:
        return None
    # 도로명과 건물 본번·부번이 모두 같아야 상세주소만 바뀐 것으로 본다.
    found = re.match(r"^(.+?(?:로|길)\s+\d+(?:-\d+)?)(?=$|[,(]|\s+[가-힣A-Za-z(])", address.strip())
    return " ".join(found[1].split()) if found else None


def select_changes(place, old, new, limit):
    number = new.get("phone")
    if (
        number
        and number != old.get("phone")
        and (not match.phone(number) or not re.fullmatch(r"[0-9 ()+-]+", number))
    ):
        return {}, "전화번호 확인 필요"
    changes = match.differences(place, new)
    delta = match.differences(old, new)
    if "name" in changes or "name" in delta:
        return {}, "상호 변경"
    if (changes.keys() | delta.keys()) & COORDS:
        for origin in (place, old):
            distance = match.distance_meters(origin, new)
            if distance is None or distance > limit:
                return {}, "좌표 확인 필요"
    if "address" in changes or "address" in delta:
        base = road(new.get("address"))
        if not base or any(road(row.get("address")) != base for row in (place, old)):
            return {}, "이전 또는 주소 확인 필요"
    fields = changes.keys() & delta.keys() & FIELDS
    if fields & COORDS:
        fields |= changes.keys() & COORDS
    check = fields | (COORDS if fields & COORDS else set())
    for field in check:
        before, prior = place.get(field), old.get(field)
        if field == "phone":
            if before and match.phone(before) and match.phone(before) == match.phone(prior):
                continue
        if before != prior:
            return {}, "수동 수정 가능성"
    return {field: changes[field]["after"] for field in sorted(fields)}, None


def initial_changes(place, new):
    if any(not r.get("address") or "*" in r["address"] for r in (place, new)):
        return {}, "주소 마스킹·누락"
    if any(r.get(f) is None for r in (place, new) for f in COORDS):
        return {}, "좌표 누락"
    if "name" in match.differences(place, new):
        return {}, "상호 변경"
    if "phone" in match.differences(place, new):
        return {}, "전화번호 확인 필요"
    return select_changes(place, place, new, 10)


def combine(decisions):
    if any(d != decisions[0] for d in decisions):
        return {}, "겸업 인허가 불일치"
    return decisions[0]


def run(
    db: Session,
    root: Path,
    *,
    max_distance_m: float = 10,
    apply=False,
    initial=False,
    approval=None,
    scheduled_run_id=None,
):
    if max_distance_m != 10:
        raise ValueError("허용 거리는 10m입니다.")
    if approval and not initial:
        raise ValueError("최초 정리 전용 승인값입니다.")
    log, current, previous = guard.load_collections(db, root)
    if scheduled_run_id is not None and (
        log.id != scheduled_run_id or initial or not apply or previous is None
    ):
        raise ValueError("통합 실행과 최신 일일 수집본 불일치")
    if initial and db.scalar(
        select(PlaceSyncLog.id)
        .where(
            PlaceSyncLog.mode == "apply",
            PlaceSyncLog.status == "success",
            PlaceSyncLog.input_manifest["job"].astext == policy.APPLY_JOB,
            PlaceSyncLog.input_manifest["refreshMode"].astext == "initial",
        )
        .limit(1)
    ):
        raise ValueError("최초 정리 완료")
    prior = db.scalar(
        select(PlaceSyncLog).where(
            PlaceSyncLog.mode == "apply",
            PlaceSyncLog.status == "success",
            PlaceSyncLog.input_manifest["job"].astext == policy.APPLY_JOB,
            PlaceSyncLog.input_manifest["runId"].astext == str(log.id),
        )
    )
    if prior:
        if initial:
            raise ValueError("이미 반영한 수집본")
        return _replay(db, prior, None)
    _, report, places = guard._verify_report(db, root, log, current, previous, daily=True)
    eligible = policy.eligible_places(report)
    by_key = {p["sourceKey"]: p for p in places}
    now = match.snapshot(current)
    old = match.snapshot(previous) if previous else {}
    links = defaultdict(list)
    for row in report["licenses"]:
        if row["matchStatus"] == "matched":
            links[row["sourceKey"]].append(row)
    plan, review = {}, {}
    for key, rows in links.items():
        if not any(r["changes"] or (not initial and r.get("licenseChanges")) for r in rows):
            continue
        if eligible.get(key) != "change_candidate" or any(
            (
                not initial
                and (r["delta"] not in ("updated", "unchanged") or r["previousStatus"] != "active")
            )
            or r["status"] != "active"
            for r in rows
        ):
            review[key] = "연결·상태 또는 기준 수집본 확인"
            continue
        # 미실행·차단된 날의 차이와 수동 수정은 구분할 수 없다. 재반영 대신 검토로 남긴다.
        remaining = {field for row in rows for field in row["changes"]}
        if not initial and not any(r["delta"] == "updated" for r in rows):
            review[key] = "미반영 차이 확인: " + ", ".join(sorted(remaining))
            continue
        decisions = [
            initial_changes(by_key[key], now[match.license_key(r)])
            if initial
            else select_changes(
                by_key[key], old[match.license_key(r)], now[match.license_key(r)], max_distance_m
            )
            for r in rows
        ]
        fields, reason = combine(decisions)
        if reason:
            review[key] = reason
            continue
        if fields:
            plan[key] = fields
        if not initial and (pending := remaining - fields.keys()):
            review[key] = "미반영 차이 확인: " + ", ".join(sorted(pending))
    result = {
        "runId": str(log.id),
        "review": review,
        "fields": {k: sorted(v) for k, v in plan.items()},
    }
    if initial:
        result["changes"] = {
            k: {f: {"before": by_key[k][f], "after": v} for f, v in fields.items()}
            for k, fields in plan.items()
        }
        result["approval"] = hashlib.sha256(
            json.dumps(result, sort_keys=True, allow_nan=False).encode()
        ).hexdigest()
        if apply and approval != result["approval"]:
            raise ValueError("최초 정리 미리보기 승인값 불일치")
    if not apply or not plan:
        return {**result, "updated": 0}
    # 변경되지 않은 좌표 성분 등 판단에 사용한 값도 잠금 후 다시 확인한다.
    for place in db.scalars(
        select(Place)
        .where(Place.source_key.in_(plan))
        .order_by(Place.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ):
        if any(getattr(place, f) != by_key[place.source_key][f] for f in (*FIELDS, "name")):
            raise ValueError("자동 갱신 판단 이후 업체 정보 변경")
    audit = guard._apply_plan(
        db,
        root,
        log.id,
        plan,
        automatic="initial" if initial else "daily",
        commit=scheduled_run_id is None,
    )
    return {**result, **audit.counts, "auditId": str(audit.id)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--initial", action="store_true", help="최초 1회 정리")
    parser.add_argument("--approval", help="최초 정리 미리보기 승인값")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    import_models()
    with Session(engine) as db:
        result = run(db, args.root, apply=args.apply, initial=args.initial, approval=args.approval)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
