import re
from datetime import date, datetime
from uuid import UUID

from pydantic import ConfigDict, Field, StrictInt, field_validator

from app.core.schemas import ApiModel


class DeliveryInput(ApiModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid", hide_input_in_errors=True)

    recipient_name: str
    phone: str
    postal_code: str
    address: str
    address_detail: str | None = None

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

    @field_validator("address_detail")
    @classmethod
    def empty_to_none(cls, value: str | None) -> str | None:
        return value or None


class CheckoutInput(DeliveryInput):
    delivery_request: str | None = None
    payment_method: str

    @field_validator("delivery_request")
    @classmethod
    def empty_request(cls, value: str | None) -> str | None:
        return value or None

    @field_validator("payment_method")
    @classmethod
    def validate_payment(cls, value: str) -> str:
        if value not in ("신용·체크카드", "간편결제", "계좌이체"):
            raise ValueError("결제 수단을 선택해 주세요.")
        return value


class PurchaseRead(ApiModel):
    """구매한 상품 하나. review_id가 있으면 이미 후기를 썼다."""

    order_item_id: UUID
    product_id: UUID
    name: str  # 주문할 때의 상품 이름
    option: str
    image_url: str
    purchased_on: date
    status: str  # 배송 상태. delivered여야 후기를 쓸 수 있다
    review_id: UUID | None
    questions: list[str]  # 후기에서 물을 속성 이름. 예: ["size", "comfort"]


class SelectionInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    product_id: UUID
    option_id: UUID
    quantity: StrictInt = Field(gt=0)
    expected_unit_price: StrictInt = Field(ge=0)


class AttemptInput(ApiModel):
    model_config = ConfigDict(extra="forbid")

    expected_user_id: UUID
    idempotency_key: UUID


class CreateOrderInput(AttemptInput):
    checkout: CheckoutInput
    items: list[SelectionInput] = Field(min_length=1)


class DeliveryRead(ApiModel):
    recipient_name: str
    phone: str
    postal_code: str
    address: str
    address_detail: str | None


class ReceiptItem(ApiModel):
    order_item_id: UUID
    product_id: UUID
    option_id: UUID
    name: str
    option: str
    quantity: int
    unit_price: int
    status: str
    image_url: str


class ReceiptRead(DeliveryRead):
    order_id: UUID
    order_code: str  # 화면에 보여 주는 짧은 번호. 예: ORD-261228-5A717BE3
    created_at: datetime
    subtotal: int
    shipping: int
    total: int
    delivery_request: str | None
    payment_method: str
    items: list[ReceiptItem]


class OrderHistoryItem(ReceiptItem):
    review_id: UUID | None  # 있으면 이미 후기를 썼다
    is_sold_out: bool  # 산 옵션을 지금 다시 살 수 없다. 품절, 판매 중지, 검수 중


class OrderHistory(ApiModel):
    """주문 목록의 주문 하나. 받는 사람, 연락처, 주소, 배송 요청은 넣지 않는다."""

    order_id: UUID
    order_code: str  # ReceiptRead와 같은 번호
    created_at: datetime
    subtotal: int
    shipping: int
    total: int
    items: list[OrderHistoryItem]


class OrderHistoryPage(ApiModel):
    orders: list[OrderHistory]
    has_more: bool  # true면 마지막 주문 번호를 before로 보내 이어서 받는다
