from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from app.auth.dependencies import ensure_allowed_origin
from app.core.db import DbSession
from app.notifications import service
from app.notifications.schemas import NotificationList, NotificationRead
from app.users.service import CurrentUserId

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("")
def list_notifications(
    db: DbSession, user_id: CurrentUserId, response: Response,
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
) -> NotificationList:
    response.headers["Cache-Control"] = "no-store"
    return service.list_notifications(db, user_id, page)


@router.patch("/{notification_id}/read", dependencies=[Depends(ensure_allowed_origin)])
def mark_read(notification_id: UUID, db: DbSession, user_id: CurrentUserId) -> NotificationRead:
    return service.mark_read(db, user_id, notification_id)
