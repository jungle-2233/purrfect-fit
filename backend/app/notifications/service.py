from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.notifications.models import Notification
from app.notifications.schemas import NotificationList, NotificationRead


def create_notification(
    db: Session,
    *,
    user_id: UUID,
    event_key: str,
    type: str,
    message: str,
    link: str | None = None,
) -> bool:
    """새로 저장하면 True. 원본을 저장하는 호출자가 트랜잭션을 마친다."""
    stmt = (
        insert(Notification)
        .values(user_id=user_id, event_key=event_key, type=type, message=message, link=link)
        .on_conflict_do_nothing(index_elements=["user_id", "event_key"])
        .returning(Notification.id)
    )
    return db.scalar(stmt) is not None


def mark_notification_read_by_event(db: Session, *, user_id: UUID, event_key: str) -> bool:
    """편지 열람 등 원본 처리와 함께 사용한다. 이미 읽었거나 없으면 False."""
    stmt = (
        update(Notification)
        .where(
            Notification.user_id == user_id,
            Notification.event_key == event_key,
            Notification.read_at.is_(None),
        )
        .values(read_at=func.now())
        .returning(Notification.id)
    )
    return db.scalar(stmt) is not None


def list_notifications(db: Session, user_id: UUID) -> NotificationList:
    rows = db.scalars(
        select(Notification)
        .where(Notification.user_id == user_id)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
    )
    items = [NotificationRead.model_validate(row) for row in rows]
    return NotificationList(items=items, unread_count=sum(item.read_at is None for item in items))


def mark_read(db: Session, user_id: UUID, notification_id: UUID) -> NotificationRead:
    """종에서 읽을 때는 알림만 변경한다."""
    owner = (Notification.user_id == user_id, Notification.id == notification_id)
    db.execute(
        update(Notification)
        .where(*owner, Notification.read_at.is_(None))
        .values(read_at=func.now())
    )
    row = db.scalar(select(Notification).where(*owner).execution_options(populate_existing=True))
    if row is None:
        raise HTTPException(status_code=404, detail="알림을 찾을 수 없습니다.")
    result = NotificationRead.model_validate(row)
    db.commit()
    return result
