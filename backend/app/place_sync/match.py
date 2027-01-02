"""인허가 수집본과 업체 목록을 대조한다. 결과는 검토용이며 DB에 쓰지 않는다."""

import argparse
import json
import re
import unicodedata
from collections import Counter, defaultdict
from math import asin, cos, radians, sin, sqrt
from pathlib import Path

CATEGORY = {"grooming": "grooming", "boarding": "hotel", "hospital": "hospital"}
FIELDS = ("name", "address", "phone", "latitude", "longitude")
Key = tuple[str, str, str]


def license_key(row: dict) -> Key:
    key = row["source"], row["licenseType"], row["managementNo"]
    if key[1] not in CATEGORY or not all(isinstance(v, str) and v.strip() == v and v for v in key):
        raise ValueError("인허가 식별자 오류")
    return key


def indexed(rows, key):
    result = {}
    for row in rows:
        identity = key(row)
        if not identity or identity in result:
            raise ValueError(f"비어 있거나 중복된 식별자 {identity}")
        result[identity] = row
    return result


def text(value):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", value or "").casefold())


def phone(value):
    digits = re.sub(r"\D", "", value or "")
    return digits if len(digits) >= 8 and len(set(digits)) > 1 else ""


def distance(a, b):
    meters = distance_meters(a, b)
    return round(meters, 1) if meters is not None else None


def distance_meters(a, b):
    coords = [row.get(field) for row in (a, b) for field in ("latitude", "longitude")]
    if None in coords:
        return None
    lat, lon, other_lat, other_lon = map(radians, coords)
    h = (
        sin((lat - other_lat) / 2) ** 2
        + cos(lat) * cos(other_lat) * sin((lon - other_lon) / 2) ** 2
    )
    return 12742000 * asin(sqrt(min(1, h)))


def signals(row):
    address = row.get("address") or ""
    return {
        "name": text(row["name"]),
        "address": text(address) if "*" not in address else "",
        "phone": phone(row.get("phone")),
    }


def differences(place, row):
    changes = {}
    for field in FIELDS:
        old, new = place.get(field), row.get(field)
        if new in (None, "") or (field == "address" and "*" in new):
            continue
        if field == "phone" and (not phone(new) or phone(old) == phone(new)):
            continue
        if field in ("name", "address") and text(old) == text(new):
            continue
        if (
            field in ("latitude", "longitude")
            and old is not None
            and round(old, 6) == round(new, 6)
        ):
            continue
        if old != new:
            changes[field] = {"before": old, "after": new}
    return changes


class EvidenceIndex:
    """업체와 인허가 모두 같은 비교 근거를 사용한다."""

    def __init__(self, records):
        self.records = records
        self.lookup = defaultdict(set)
        for key, record in records.items():
            for field, value in signals(record).items():
                if value:
                    self.lookup[field, value].add(key)

    def matches(self, row, linked=None, state=None):
        hits = defaultdict(list)
        if linked:
            hits[linked].append(state)
        for field, value in signals(row).items():
            if value:
                for key in self.lookup[field, value]:
                    hits[key].append(field)
        for key in sorted(hits):
            evidence = hits[key]
            meters = distance(self.records[key], row)
            if meters is not None and meters <= 75:
                evidence.append("nearby")
            # 같은 건물의 주소와 좌표는 서로 독립적인 근거가 아니다.
            if key != linked and (
                len(evidence) < 2 or not {"name", "phone"}.intersection(evidence)
            ):
                continue
            yield key, evidence, meters


class PlaceIndex:
    def __init__(self, places):
        self.places = indexed(
            (p for p in places if not p.get("isDemo") and p.get("storeId") is None),
            lambda p: p["sourceKey"],
        )
        self.evidence = EvidenceIndex(self.places)
        self.links = {}
        for key, place in self.places.items():
            for link in place.get("licenses", []):
                identity = license_key(link)
                if link["matchStatus"] not in ("matched", "pending", "excluded"):
                    raise ValueError("연결 상태 오류")
                if identity in self.links:
                    raise ValueError(f"인허가 연결 중복 {identity}")
                self.links[identity] = (key, link["matchStatus"])

    def candidates(self, row):
        identity = license_key(row)
        linked, state = self.links.get(identity, (None, None))
        result = []
        for key, evidence, meters in self.evidence.matches(row, linked, state):
            place = self.places[key]
            result.append(
                {
                    "sourceKey": key,
                    "evidence": evidence,
                    "distanceM": meters,
                    "sameCategory": CATEGORY[row["licenseType"]] in place["categories"],
                    "isActive": place["isActive"],
                }
            )
        return result


def classify(index, row, previous):
    identity = license_key(row)
    candidates = index.candidates(row)
    key, state = index.links.get(identity, (None, None))
    result = {"candidates": candidates, "sourceKey": key, "changes": {}}
    if state == "excluded":
        return result | {"action": "excluded", "sourceKey": None}
    if state != "matched":
        if len(candidates) > 1:
            return result | {"action": "ambiguous"}
        if not candidates:
            added = previous is None and row["status"] == "active"
            return result | {"action": "new_candidate" if added else "unlinked"}
        candidate = candidates[0]
        key = candidate["sourceKey"]
        result["sourceKey"] = key
        evidence = candidate["evidence"]
        if not candidate["isActive"]:
            return result | {"action": "hidden_review"}
        if not candidate["sameCategory"]:
            # 같은 병원의 타 업종 인허가가 폐업해도 병원 상태에는 영향을 주지 않는다.
            return result | {"action": "category_review", "sourceKey": key if state else None}
        if "name" not in evidence or not {"address", "phone", "nearby"}.intersection(evidence):
            return result | {"action": "identity_review"}
        if candidate["distanceM"] is not None and candidate["distanceM"] > 75:
            return result | {"action": "identity_review"}
    place = index.places[key]
    old = previous.get("sourceUpdatedAt") if previous else None
    if old and (not row.get("sourceUpdatedAt") or row["sourceUpdatedAt"] < old):
        return result | {"action": "stale_review"}
    if not place["isActive"]:
        return result | {"action": "hidden_review"}
    if previous and previous["status"] != row["status"]:
        return result | {"action": "status_review"}
    if row["status"] != "active":
        return result | {"action": "status_review"}
    if CATEGORY[row["licenseType"]] not in place["categories"]:
        return result | {"action": "category_review"}
    changes = differences(place, row)
    return result | {"action": "change_candidate" if changes else "unchanged", "changes": changes}


def snapshot(data):
    records = indexed(data["licenses"], license_key)
    counts = Counter(k[1] for k in records)
    if set(counts) != set(CATEGORY) or dict(counts) != data["counts"]:
        raise ValueError("3개 업종별 인허가 건수 불일치")
    for row in records.values():
        if (
            row["source"] != "mois"
            or row["status"] not in ("active", "closed", "suspended", "unknown")
            or not row["payloadHash"]
        ):
            raise ValueError("수집 출처·상태·해시 오류")
    return records


def compare(places, current, previous, *, blocked=()):
    index = PlaceIndex(places)
    for identity in blocked:
        index.links[identity] = (None, "excluded")
    now = snapshot(current)
    old = snapshot(previous) if previous is not None else {}
    records = []
    by_place = defaultdict(list)
    uncertain = set()
    known = {k for k in index.links if k[0] == "mois"}
    for identity in sorted(now.keys() | old.keys() | known):
        row = now.get(identity)
        before = old.get(identity)
        key, state = index.links.get(identity, (None, None))
        if row is None:
            result = {"sourceKey": key, "action": "missing_review", "candidates": [], "changes": {}}
            delta = "missing" if before is not None else "not_observed"
        else:
            # 첫 수집에서는 미연결 인허가 전부를 신규 업체로 제안하지 않는다.
            result = classify(index, row, row if previous is None else before)
            if previous is None:
                delta = "baseline"
            elif before is None:
                delta = "added"
            elif before["status"] != row["status"]:
                delta = "status_changed"
            elif before["payloadHash"] != row["payloadHash"]:
                delta = "updated"
            else:
                delta = "unchanged"
        source, kind, number = identity
        result.update(
            source=source,
            licenseType=kind,
            managementNo=number,
            delta=delta,
            previousStatus=before and before["status"],
            status=row and row["status"],
            name=(row or before or {}).get("name"),
            matchStatus=state,
        )
        if row and before and delta in ("updated", "status_changed"):
            result["licenseChanges"] = {
                field: {"before": before.get(field), "after": row.get(field)}
                for field in (*FIELDS, "status", "rawStatus", "statusCode")
                if before.get(field) != row.get(field)
            }
        records.append(result)
        if result["action"] == "ambiguous":
            uncertain.update(c["sourceKey"] for c in result["candidates"])
        if result["sourceKey"] and state != "excluded":
            by_place[result["sourceKey"]].append(result)
    summaries = []
    for key, place in sorted(index.places.items()):
        # 과거 미연결 폐업 이력은 기존 연결을 덮지 않고 별도 검토 대상으로 남긴다.
        all_rows = by_place[key]
        rows = [
            r
            for r in all_rows
            if r["matchStatus"] or r["status"] == "active" or r["delta"] == "status_changed"
        ]
        kinds = [r["licenseType"] for r in rows]
        actions = {r["action"] for r in rows}
        if not place["isActive"]:
            action = "keep_hidden"
        elif key in uncertain:
            action = "review"
        elif not rows:
            action = "review" if all_rows else "unmatched"
        elif len(kinds) != len(set(kinds)) or actions - {"change_candidate", "unchanged"}:
            action = "review"
        elif set(place["categories"]) != {CATEGORY[k] for k in kinds}:
            action = "review"
        elif any(
            len({r["changes"][field]["after"] for r in rows if field in r["changes"]}) > 1
            for field in FIELDS
        ):
            action = "review"
        elif "change_candidate" in actions:
            action = "change_candidate"
        else:
            action = "unchanged"
        summaries.append(
            {"sourceKey": key, "name": place["name"], "action": action, "licenseCount": len(rows)}
        )
    return {
        "placeCounts": dict(Counter(p["action"] for p in summaries)),
        "licenseCounts": dict(Counter(r["action"] for r in records)),
        "deltaCounts": dict(Counter(r["delta"] for r in records)),
        "places": summaries,
        "licenses": records,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("places", "current", "previous", "output"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    result = compare(
        *(json.loads(p.read_text("utf-8-sig")) for p in (args.places, args.current, args.previous))
    )
    with args.output.open("x", encoding="utf-8") as file:
        json.dump(result, file, ensure_ascii=False, allow_nan=False)
    print(result["placeCounts"], result["deltaCounts"])


if __name__ == "__main__":
    main()
