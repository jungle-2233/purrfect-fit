from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, StringConstraints

from app.core.schemas import ApiModel

MEMO_LENGTH = 300
Memo = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=MEMO_LENGTH, pattern=r"^[^\x00]*$"),
]
SpecialNote = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=500, pattern=r"^[^\x00]*$")
]


class RecordCreate(ApiModel):
    checks: list[str] = []
    memo: Memo = ""
    special_note: SpecialNote = ""


class VisitRecordRead(ApiModel):
    record_id: UUID
    reservation_id: UUID
    service_type: Literal["grooming", "hotel"]
    checks: list[str]
    memo: str | None
    special_note: str | None
    image_urls: list[str]
    created_at: datetime


class MyRecordRead(VisitRecordRead):
    place_phone: str | None  # 문의는 채팅 대신 가게 전화로 한다


class SellerRecordRead(ApiModel):
    record: VisitRecordRead | None
    can_write: bool  # 완료한 지 3일 안이고 아직 기록이 없는지


class PolishInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    memo: Annotated[Memo, Field(min_length=1)]


class PolishRead(ApiModel):
    memo: str
