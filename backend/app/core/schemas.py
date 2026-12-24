from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class ApiModel(BaseModel):
    """요청·응답 스키마의 부모. Python은 weight_kg, JSON은 weightKg로 쓴다."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)
