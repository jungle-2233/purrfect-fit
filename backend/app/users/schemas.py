from typing import Annotated

from pydantic import ConfigDict, Field, StringConstraints

from app.core.schemas import ApiModel


class UserUpdate(ApiModel):
    """보낸 값만 고친다. 기본값은 안 보내도 되게 할 뿐 저장하지 않는다."""

    model_config = ConfigDict(extra="forbid")

    display_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)
    ] = ""
    marketing_opt_in: bool = False


class PasswordChange(ApiModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
