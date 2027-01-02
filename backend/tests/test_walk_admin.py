"""산책 모임 신고를 관리자가 확인하고 처리한다. 기준은 docs/data-format/walk.md에 있다."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from penpal_guardian import Guardian, strict_client
from sqlalchemy import select, update
from test_walk_api import TEMPER
from test_walk_safety import Member, seat

from app.core.config import settings
from app.main import app
from app.walks.models import WalkReport

URL = "/api/admin/walk-reports"


@pytest.fixture
def host(db, client):
    db.execute(update(WalkReport).values(status="handled", handled_at=datetime.now(UTC)))
    return Member(db, "보리")


@pytest.fixture
def guest(db, host):
    return Member(db, "콩이")


@pytest.fixture
def admin(db, host, monkeypatch):
    user = Guardian(db, "관리자네", is_on=None)
    monkeypatch.setattr(settings, "admin_user_ids", [user.user_id])
    return strict_client(db, user.user_id)


def report(db, reporter, host, reason="danger", **body):
    """reporter가 host의 모임에 참가해 신고한다."""
    # 테스트에서는 모두 같은 시각에 저장되어, 먼저 한 신고를 앞당겨 순서를 정한다
    db.execute(update(WalkReport).values(created_at=WalkReport.created_at - timedelta(hours=1)))
    walks = [walk_id for walk_id, walk in host.walks().items() if walk["role"] == "host"]
    walk_id = walks[0] if walks else host.opened()
    assert reporter.join(walk_id).status_code == 200
    response = reporter.report(walk_id, seat(db, walk_id, host), reason, **body)
    assert response.status_code == 200, response.text
    query = select(WalkReport.id).where(WalkReport.reporter_user_id == reporter.user_id)
    return str(db.scalar(query))


def test_only_admins(db, host, guest, admin):
    report_id = report(db, guest, host)
    for method, path in (
        ("GET", URL), ("GET", f"{URL}/{report_id}"), ("POST", f"{URL}/{report_id}/handle"),
    ):  # fmt: skip
        assert TestClient(app).request(method, path).status_code == 401
        assert strict_client(db, guest.user_id).request(method, path).status_code == 403
    assert db.get(WalkReport, report_id).status == "received"


def test_list_and_detail(db, host, guest, admin):
    report(db, Member(db, "초코"), host)
    host.send(next(iter(host.walks())), "5분 늦어요")
    report_id = report(db, guest, host, "other", detail="물렸어요: 정말")
    host.save_temper(**TEMPER | {"walkBite": "yes"})  # 신고한 뒤에 고쳐도 그때 것을 보여 준다
    first, second = admin.get(URL).json()["items"]
    assert first["reportId"] == report_id
    assert (first["reason"], first["detail"]) == ("other", "물렸어요: 정말")
    assert (first["reportedDogName"], first["reportCount"]) == ("보리", 2)
    assert (second["reason"], second["detail"]) == ("danger", None)

    response = admin.get(f"{URL}/{report_id}")
    detail = response.json()
    assert (detail["reporterDogName"], detail["meetingSpot"]) == ("콩이", "visitor_center")
    assert [one["body"] for one in detail["notices"]] == ["5분 늦어요"]
    assert (detail["isReportedHost"], detail["walkGreeting"], detail["walkBite"]) == (
        True, "friendly", "no",
    )  # fmt: skip
    assert response.headers["cache-control"] == "no-store"
    text = response.text + admin.get(URL).text
    secrets = ("secret.example", "비밀 이름", str(host.user_id), str(guest.user_id))
    assert not any(secret in text for secret in secrets)


def test_handle_moves_to_handled(db, host, guest, admin):
    report_id = report(db, guest, host)
    response = admin.post(f"{URL}/{report_id}/handle")
    assert (response.status_code, response.json()["status"]) == (200, "handled")
    assert admin.get(URL).json()["items"] == []
    items = admin.get(URL, params={"status": "handled"}).json()["items"]
    assert [item["reportId"] for item in items] == [report_id]
    # 다시 눌러도 90일을 세는 때가 밀리지 않는다
    again = admin.post(f"{URL}/{report_id}/handle").json()
    assert again["handledAt"] == response.json()["handledAt"]
    assert admin.post(f"{URL}/{uuid4()}/handle").status_code == 404


def test_admin_cannot_see_reports_about_self(db, host, guest, monkeypatch):
    report_id = report(db, guest, host)
    monkeypatch.setattr(settings, "admin_user_ids", [host.user_id])
    mine = strict_client(db, host.user_id)
    assert mine.get(URL).json()["items"] == []
    assert mine.get(f"{URL}/{report_id}").status_code == 404
    assert mine.post(f"{URL}/{report_id}/handle").status_code == 404


def test_paging(db, host, guest, admin, monkeypatch):
    monkeypatch.setattr("app.walks.reports.PAGE_SIZE", 1)
    first = report(db, Member(db, "초코"), host)
    second = report(db, guest, host)
    for page, report_id, has_more in ((1, second, True), (2, first, False)):
        body = admin.get(URL, params={"page": page}).json()
        assert ([x["reportId"] for x in body["items"]], body["hasMore"]) == ([report_id], has_more)
