"""정기 비교와 실제 반영 직전에 같은 중단 기준을 사용한다."""

import json
from datetime import timedelta
from http.client import HTTPException, HTTPSConnection
from urllib.parse import urlsplit

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import select

from app.place_sync.models import PlaceSyncLog

APPLY_JOB = "mois-place-update"
RETENTION = timedelta(days=30)


def eligible_places(report: dict) -> dict[str, str]:
    # 겸업은 한 업체로 계산한다. 일부만 확정된 업체는 분모에도 넣지 않는다.
    matched = set()
    unconfirmed = set()
    for row in report["licenses"]:
        if row["matchStatus"] == "matched":
            matched.add(row["sourceKey"])
        elif row["matchStatus"] != "excluded" and row["status"] == "active":
            unconfirmed.add(row["sourceKey"])
    matched -= unconfirmed
    return {
        p["sourceKey"]: p["action"]
        for p in report["places"]
        if p["sourceKey"] in matched and p["action"] in ("unchanged", "change_candidate")
    }


MISSING_DELTAS = {"missing", "not_observed"}


def daily_changes(report, eligible):
    # 신규 공개 업체는 등록 직전 new_count로 검사한다. 등록 직후 재검증에서 중복 집계하지 않는다.
    return {
        row["sourceKey"]
        for row in report["licenses"]
        if row["matchStatus"] == "matched"
        and row["sourceKey"] in eligible
        and (
            row["delta"] in ("updated", "status_changed")
            or (row["delta"] == "added" and eligible[row["sourceKey"]] == "change_candidate")
        )
    }


def stop_reason(report: dict, *, new_count: int = 0, daily: bool = False) -> str | None:
    # 원본 집계에는 제외된 인허가도 남는다. 검토를 마친 행만 중단 판단에서 뺀다.
    if any(
        row["delta"] in MISSING_DELTAS and row["matchStatus"] != "excluded"
        for row in report["licenses"]
    ):
        return "인허가 누락"
    eligible = eligible_places(report)
    if daily:
        # 기존 DB와의 누적 차이는 제외한다. 겸업은 당일 변경된 업체 한 곳으로 센다.
        changed = len(daily_changes(report, eligible))
    else:
        changed = sum(action == "change_candidate" for action in eligible.values())
    if changed and (changed >= 100 or changed * 20 >= len(eligible)):
        return f"대량 변경 {changed}/{len(eligible)}곳, 수동 검토 필요"
    total = len(eligible) + new_count
    if new_count and (
        changed + new_count >= 100 or (eligible and (changed + new_count) * 20 >= total)
    ):
        return f"신규 포함 대량 변경 {changed + new_count}/{total}곳, 수동 검토 필요"
    return None


class AlertSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    discord_webhook_data_alert: SecretStr = SecretStr("")


def notify(reason: str) -> None:
    """고정된 사유와 집계만 전달하고 웹훅 주소와 예외 본문은 출력하지 않는다."""
    try:
        url = AlertSettings().discord_webhook_data_alert.get_secret_value().strip()
        if not url:
            print("공공데이터 개발 알림 미설정", flush=True)
            return
        target = urlsplit(url)
        if (
            target.scheme != "https"
            or target.hostname != "discord.com"
            or not target.path.startswith("/api/webhooks/")
        ):
            raise ValueError
        body = json.dumps({"content": f"[공공데이터] {reason}", "allowed_mentions": {"parse": []}})
        conn = HTTPSConnection("discord.com", timeout=5)
        try:
            conn.request("POST", target.path, body, {"Content-Type": "application/json"})
            if not 200 <= conn.getresponse().status < 300:
                raise ValueError
        finally:
            conn.close()
    except HTTPException, OSError, ValueError:
        print("공공데이터 개발 알림 전송 실패", flush=True)


def expire_backups(db, now):
    query = (
        select(PlaceSyncLog)
        .where(
            PlaceSyncLog.mode == "apply",
            PlaceSyncLog.input_manifest["job"].astext == APPLY_JOB,
            PlaceSyncLog.input_manifest["backup"].is_not(None),
            PlaceSyncLog.finished_at <= now - RETENTION,
        )
        .with_for_update()
    )
    for log in db.scalars(query):
        manifest = dict(log.input_manifest)
        del manifest["backup"]
        log.input_manifest = manifest
