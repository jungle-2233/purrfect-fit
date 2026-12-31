from typing import Annotated

from pydantic import ConfigDict, Field

from app.core.schemas import ApiModel

# 3D 서버가 주는 번호의 모양. 화면이 이 값으로 주소를 만들므로 다른 글자는 받지 않는다
CustomModelId = Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]
PhotoKey = Annotated[str, Field(pattern=r"^[0-9a-z]{1,11}$")]


class CustomModelSave(ApiModel):
    model_config = ConfigDict(extra="forbid")

    custom_model_id: CustomModelId
    photo_key: PhotoKey


class CustomModelRead(ApiModel):
    """지금 사진으로 만든 3D. 없거나 그 뒤에 사진이 바뀌었으면 둘 다 null이다."""

    custom_model_id: str | None = None
    photo_key: str | None = None
