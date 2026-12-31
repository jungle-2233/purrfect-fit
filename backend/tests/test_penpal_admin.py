"""개개팅 신고 확인과 이용 정지(A). 번호는 docs/penpal-server-spec.md의 완료 기준이다."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from penpal_guardian import Guardian, befriend, send
from sqlalchemy import select, update

from app.auth.security import create_access_token
from app.core.config import settings
from app.main import app
from app.penpals.models import PenpalReport
from app.pets.models import Pet
from app.users.models import AuthSession

CANNOT_MEET = "지금은 이 강아지에게 편지를 보낼 수 없어요."
URL = "/api/admin/penpal-reports"
SUSPENDED = "운영 기준에 따라 새 펜팔을 시작할 수 없어요."


def strict_client(db, user_id):
    """관리자 API는 로그인 기록까지 확인하므로 기록이 있는 로그인을 만든다."""
    family_id = uuid4()
    expires_at = datetime.now(UTC) + timedelta(hours=1)
    db.add(
        AuthSession(
            user_id=user_id, family_id=family_id, token_hash=uuid4().hex, expires_at=expires_at
        )
    )
    db.commit()
    token = create_access_token(user_id=user_id, family_id=family_id, token_version=0)
    return TestClient(app, headers={"Authorization": f"Bearer {token}"})


@pytest.fixture
def people(db, client, monkeypatch):
    monkeypatch.setattr(settings, "penpal_trial", False)
    db.execute(update(PenpalReport).values(status="handled", handled_at=datetime.now(UTC)))
    return Guardian(db, "콩이"), Guardian(db, "보리"), Guardian(db, "초코")


@pytest.fixture
def admin(db, people, monkeypatch):
    user = Guardian(db, "관리자네", is_on=None)
    monkeypatch.setattr(settings, "admin_user_ids", [user.user_id])
    return strict_client(db, user.user_id)


def report(db, reporter, reported, **body):
    """reporter가 먼저 쓰고 reported가 답장한 펜팔을 신고한다."""
    # 테스트에서는 모두 같은 시각에 저장되어, 먼저 한 신고를 앞당겨 순서를 정한다
    db.execute(update(PenpalReport).values(created_at=PenpalReport.created_at - timedelta(hours=1)))
    penpal_id = befriend(reporter, reported)
    response = reporter.post(f"/{penpal_id}/report", **(body or {"reason": "abuse"}))
    assert response.status_code == 200, response.text
    query = select(PenpalReport.id).where(PenpalReport.reporter_user_id == reporter.user_id)
    return str(db.scalar(query))


def handle(admin, report_id, **body):
    response = admin.post(f"{URL}/{report_id}/handle", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_a01_only_admins(db, people, admin):
    kong, bori, _ = people
    report_id = report(db, kong, bori)
    calls = [
        ("GET", URL, None),
        ("GET", f"{URL}/{report_id}", None),
        ("POST", f"{URL}/{report_id}/handle", {"isSuspended": True}),
    ]
    for method, path, body in calls:
        assert TestClient(app).request(method, path, json=body).status_code == 401
        assert strict_client(db, kong.user_id).request(method, path, json=body).status_code == 403
    assert db.get(PenpalReport, report_id).status == "received"


def test_a02_no_one_is_admin_by_default(db, people, monkeypatch):
    monkeypatch.setattr(settings, "admin_user_ids", [])
    assert strict_client(db, people[0].user_id).get(URL).status_code == 403


def test_a03_list_and_detail(db, people, admin):
    kong, bori, choco = people
    report(db, choco, bori)
    report_id = report(db, kong, bori, reason="other", detail="이상해요: 정말")
    first, second = admin.get(URL).json()["items"]
    assert first["reportId"] == report_id
    assert (first["reason"], first["detail"], first["status"]) == (
        "other", "이상해요: 정말", "received",
    )
    assert (first["reportedDogName"], first["reportCount"], first["isSuspended"]) == (
        "보리", 2, False,
    )
    assert (second["reason"], second["detail"]) == ("abuse", None)

    response = admin.get(f"{URL}/{report_id}")
    detail = response.json()
    assert (detail["reporterDogName"], detail["reportedDogName"]) == ("콩이", "보리")
    assert [(x["isReported"], x["body"]) for x in detail["letters"]] == [
        (False, "안녕하세요"), (True, "반가워요"),
    ]
    assert response.headers["cache-control"] == "no-store"
    text = response.text + admin.get(URL).text
    assert not any(x in text for x in ("secret.example", "비밀 이름", str(bori.user_id)))


def test_a04_handle_moves_to_handled(db, people, admin):
    report_id = report(db, people[0], people[1])
    handled = handle(admin, report_id)
    assert (handled["status"], handled["isSuspended"]) == ("handled", False)
    assert admin.get(URL).json()["items"] == []
    items = admin.get(URL, params={"status": "handled"}).json()["items"]
    assert report_id in [item["reportId"] for item in items]
    # 다시 눌러도 90일을 세는 때가 밀리지 않는다
    assert handle(admin, report_id)["handledAt"] == handled["handledAt"]


def test_a05_suspended_cannot_start_penpals(db, people, admin):
    kong, bori, choco = people
    friend = Guardian(db, "두부")
    old_id = befriend(bori, friend)
    waiting_id = send(choco, bori)
    report_id = report(db, kong, bori)
    assert handle(admin, report_id, isSuspended=True)["isSuspended"]

    state = bori.state()
    assert (state["isSuspended"], state["isOn"], state["drawn"]) == (True, False, None)
    for response in (
        bori.post("/join"),
        bori.post("/redraw"),
        bori.write_first(Guardian(db, "모카")),
        bori.reply(waiting_id),
    ):
        assert (response.status_code, response.json()["detail"]) == (409, SUSPENDED)
    assert bori.reply(old_id).status_code == 200  # 하던 펜팔은 이어 간다
    assert friend.reply(old_id).status_code == 200
    assert Guardian(db, "호두").write_first(bori).status_code == 409  # 뽑히지도 않는다
    assert not kong.state()["isSuspended"]


def test_a05_cannot_reply_to_suspended_senders_first_letter(db, people, admin):
    kong, bori, choco = people
    waiting_id = send(bori, choco)
    report_id = report(db, kong, bori)
    handle(admin, report_id, isSuspended=True)
    response = choco.reply(waiting_id)
    # 상대가 정지됐다는 것은 알리지 않는다
    assert (response.status_code, response.json()["detail"]) == (409, CANNOT_MEET)
    assert choco.state()["threads"][0]["status"] == "waiting"
    handle(admin, report_id, isSuspended=False)
    assert choco.reply(waiting_id).status_code == 200


def test_a06_lift_suspension(db, people, admin):
    kong, bori, _ = people
    report_id = report(db, kong, bori)
    handle(admin, report_id, isSuspended=True)
    assert handle(admin, report_id)["isSuspended"]  # 정지 여부를 안 보내면 그대로 둔다
    assert not handle(admin, report_id, isSuspended=False)["isSuspended"]
    state = bori.state()
    assert (state["isSuspended"], state["isOn"]) == (False, False)
    assert bori.post("/join").json()["isOn"]  # 본인이 다시 켠다


def test_a07_admin_cannot_see_reports_about_self(db, people, admin, monkeypatch):
    kong, bori, _ = people
    report_id = report(db, kong, bori)
    monkeypatch.setattr(settings, "admin_user_ids", [bori.user_id])
    mine = strict_client(db, bori.user_id)
    assert mine.get(URL).json()["items"] == []
    assert mine.get(f"{URL}/{report_id}").status_code == 404
    assert mine.post(f"{URL}/{report_id}/handle", json={}).status_code == 404


def test_a08_deleted_dog_and_paging(db, people, admin, monkeypatch):
    monkeypatch.setattr("app.penpals.reports.PAGE_SIZE", 1)
    kong, bori, choco = people
    report(db, choco, bori)
    report_id = report(db, kong, bori)
    db.execute(update(Pet).where(Pet.id == bori.pet_id).values(user_id=choco.user_id))
    db.commit()
    page = admin.get(URL).json()
    assert ([x["reportId"] for x in page["items"]], page["hasMore"]) == ([report_id], True)
    assert page["items"][0]["reportedDogName"] is None
    page = admin.get(URL, params={"page": 2}).json()
    assert (len(page["items"]), page["hasMore"]) == (1, False)
