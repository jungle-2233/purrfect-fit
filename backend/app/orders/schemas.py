import re

from pydantic import ConfigDict, field_validator

from app.core.schemas import ApiModel


class CheckoutInput(ApiModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid", hide_input_in_errors=True)

    recipient_name: str
    phone: str
    postal_code: str
    address: str
    address_detail: str | None = None
    delivery_request: str | None = None
    payment_method: str

    @field_validator("*")
    @classmethod
    def validate_text(cls, value: str | None) -> str | None:
        if value and "\x00" in value:
            raise ValueError("사용할 수 없는 문자가 포함되어 있습니다.")
        return value

    @field_validator("recipient_name")
    @classmethod
    def validate_recipient(cls, value: str) -> str:
        if not any(c.isalpha() for c in value):
            raise ValueError("받는 분의 이름을 입력해 주세요.")
        return value

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        digits = value.replace("-", "").replace(" ", "")
        if not re.fullmatch(r"01[016789][ -]?[0-9]{3,4}[ -]?[0-9]{4}", value) or (
            digits.startswith("010") and len(digits) != 11
        ):
            raise ValueError("휴대폰 번호를 확인해 주세요.")
        return digits

    @field_validator("postal_code")
    @classmethod
    def validate_postal_code(cls, value: str) -> str:
        if not re.fullmatch("[0-9]{5}", value):
            raise ValueError("우편번호 5자리를 입력해 주세요.")
        return value

    @field_validator("address")
    @classmethod
    def validate_address(cls, value: str) -> str:
        if not any(c.isalpha() for c in value) or not re.search("[0-9]", value):
            raise ValueError("도로명과 건물번호 또는 지번을 입력해 주세요.")
        return value

    @field_validator("address_detail", "delivery_request")
    @classmethod
    def empty_to_none(cls, value: str | None) -> str | None:
        return value or None

    @field_validator("payment_method")
    @classmethod
    def validate_payment(cls, value: str) -> str:
        if value not in ("신용·체크카드", "간편결제", "계좌이체"):
            raise ValueError("결제 수단을 선택해 주세요.")
        return value
