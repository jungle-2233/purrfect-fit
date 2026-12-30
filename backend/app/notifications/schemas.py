from datetime import datetime
from uuid import UUID

from app.core.schemas import ApiModel


class NotificationRead(ApiModel):
    id: UUID
    type: str
    message: str
    link: str | None
    read_at: datetime | None
    created_at: datetime


class NotificationList(ApiModel):
    items: list[NotificationRead]
    unread_count: int
    page: int
    has_more: bool
