import hashlib
import json
import re
from datetime import datetime, timedelta, timezone

from app.place_sync.coordinates import coordinates

KST = timezone(timedelta(hours=9))
STATUS = {"01": "active", "02": "suspended", "03": "closed"}


def _text(value: str | None) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("텍스트 필드 형식 오류")
    return " ".join(value.split()) or None


def normalize(kind: str, row: dict) -> dict:
    number = _text(row["MNG_NO"])
    name = _text(row["BPLC_NM"])
    if not number or " " in number or not name:
        raise ValueError("관리번호 또는 업체명 오류")

    code = _text(row["SALS_STTS_CD"])
    raw_status = _text(row.get("DTL_SALS_STTS_NM")) or _text(row.get("SALS_STTS_NM"))
    # 04에는 말소와 행정처분 등이 함께 들어가므로 폐업으로 단정하지 않는다.
    status = STATUS.get(code, "unknown")
    updated = _text(row.get("DAT_UPDT_PNT")) or _text(row.get("LAST_MDFCN_PNT"))
    if updated:
        updated = datetime.strptime(updated, "%Y-%m-%d %H:%M:%S").replace(tzinfo=KST).isoformat()
    phone = _text(row.get("TELNO"))
    if phone and re.fullmatch(r"[0-9() -]+", phone):
        phone = re.sub(r"\D", "", phone) or None
    point = coordinates(_text(row.get("CRD_INFO_X")), _text(row.get("CRD_INFO_Y")))
    record = {
        "source": "mois",
        "licenseType": kind,
        "managementNo": number,
        "name": name,
        "address": _text(row.get("ROAD_NM_ADDR")) or _text(row.get("LOTNO_ADDR")),
        "phone": phone,
        "longitude": point[0] if point else None,
        "latitude": point[1] if point else None,
        "status": status,
        "rawStatus": raw_status,
        "statusCode": code,
    }
    payload = json.dumps(record, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    record["payloadHash"] = hashlib.sha256(payload.encode()).hexdigest()
    record["sourceUpdatedAt"] = updated
    return record
