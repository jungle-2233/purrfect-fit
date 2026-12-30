from uuid import UUID, uuid4

from sqlalchemy import select, update

from app.notifications.models import Notification
from app.notifications.service import create_notification, mark_notification_read_by_event
from app.users.models import User

URL = "/api/notifications"


def send(db, user_id, key):
    return create_notification(
        db, user_id=user_id, event_key=key, type="penpal_letter", message="새 편지"
    )


def test_inbox_is_private_and_read_is_idempotent(db, client):
    me = db.scalar(select(User.id).where(User.display_name == "테스트 보호자"))
    other = User(email=f"{uuid4()}@example.com", display_name="다른 보호자")
    db.add(other)
    db.flush()
    assert client.get(URL).json() == {
        "items": [], "unreadCount": 0, "page": 1, "hasMore": False,
    }
    key = f"penpal_letter:{uuid4()}"
    assert send(db, me, key)
    assert send(db, other.id, key)
    foreign_id = db.scalar(select(Notification.id).where(Notification.user_id == other.id))
    db.commit()
    result = client.get(URL)
    assert result.headers["cache-control"] == "no-store"
    assert result.json()["unreadCount"] == 1
    (item,) = result.json()["items"]
    assert item["type"] == "penpal_letter"
    assert item["readAt"] is None
    assert "eventKey" not in item
    assert client.patch(f"{URL}/{foreign_id}/read").status_code == 404
    path = f"{URL}/{item['id']}/read"
    assert client.patch(path, headers={"Origin": "https://invalid.example"}).status_code == 403
    first = client.patch(path).json()["readAt"]
    assert first and client.patch(path).json()["readAt"] == first
    assert not send(db, me, key)
    assert client.get(URL).json()["unreadCount"] == 0
    assert db.get(Notification, foreign_id).read_at is None
    client.headers.pop("Authorization")
    assert client.get(URL).status_code == 401
    assert client.patch(path).status_code == 401


def test_event_read_joins_callers_transaction(db, client):
    me = db.scalar(select(User.id).where(User.display_name == "테스트 보호자"))
    key = f"penpal_letter:{uuid4()}"
    assert send(db, me, key)
    db.rollback()
    assert client.get(URL).json()["items"] == []
    assert send(db, me, key)
    assert create_notification(
        db, user_id=me, event_key=f"penpal_ended:{uuid4()}", type="penpal_ended", message="종료"
    )
    db.commit()
    assert mark_notification_read_by_event(db, user_id=me, event_key=key)
    db.rollback()
    assert client.get(URL).json()["unreadCount"] == 2
    assert not mark_notification_read_by_event(db, user_id=uuid4(), event_key=key)
    assert mark_notification_read_by_event(db, user_id=me, event_key=key)
    assert not mark_notification_read_by_event(db, user_id=me, event_key=key)
    db.commit()
    assert client.get(URL).json()["unreadCount"] == 1


def test_inbox_paginates_and_counts_unread_across_pages(db, client):
    me = db.scalar(select(User.id).where(User.display_name == "테스트 보호자"))
    for index in range(51):
        assert send(db, me, f"page-test:{index}")
    db.commit()

    first = client.get(URL).json()
    second = client.get(URL, params={"page": 2}).json()
    assert (len(first["items"]), first["page"], first["hasMore"]) == (50, 1, True)
    assert (len(second["items"]), second["page"], second["hasMore"]) == (1, 2, False)
    oldest = second["items"][0]["id"]
    assert oldest not in {item["id"] for item in first["items"]}
    assert first["unreadCount"] == second["unreadCount"] == 51
    db.execute(
        update(Notification)
        .where(Notification.user_id == me, Notification.id != UUID(oldest))
        .values(read_at=Notification.created_at)
    )
    db.commit()
    assert client.get(URL).json()["unreadCount"] == 1
    assert client.patch(f"{URL}/{oldest}/read").status_code == 200
    assert client.get(URL).json()["unreadCount"] == 0
    assert client.get(URL, params={"page": 0}).status_code == 422
