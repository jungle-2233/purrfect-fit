from typing import Literal

from app.core.schemas import ApiModel


class ChatMessageView(ApiModel):
    role: Literal["user", "assistant"]
    text: str
