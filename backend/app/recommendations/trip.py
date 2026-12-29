"""격리된 시연 카탈로그와 구매 기록을 공통 판정에 연결한다."""
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import Field
from sqlalchemy import select

from app.core.schemas import ApiModel
from app.orders.models import Order, OrderItem
from app.pets.models import Pet
from app.pets.service import get_pet
from app.products.models import Product
from app.products.service import get_product
from app.recommendations.basket import (
    Choice,
    affordable_alternative,
    evaluate_options,
    experiences,
    verify_selection,
)
from app.users.models import User

DEMO_DB = "purrfect_trip_demo"
DEMO_EMAIL = "trip@example.com"


@dataclass(frozen=True)
class Sample:
    name: str
    category: str
    price: int
    chest: int | None = None
    extra: int = 0
    ingredient: str | None = None
    code: str | None = None
    owned: bool = False
    texture: str = ""
    grams: int = 0


CATALOG = {
    "trip/coat.svg": Sample("겨울 패딩", "clothes", 29000, 43, owned=True),
    "trip/blanket.svg": Sample("여행 담요", "living", 9000, owned=True),
    "trip/jerky.svg": Sample("오리 육포", "snack", 9000, ingredient="오리", code="duck",
                             texture="hard", owned=True),
    "trip/green.svg": Sample("초록 실내 조끼", "clothes", 36000, 44, 2000),
    "trip/cream.svg": Sample("크림 실내 조끼", "clothes", 27000, 45),
    "trip/chicken.svg": Sample("닭 간식", "snack", 5000, ingredient="닭", code="chicken"),
    "trip/mixed.svg": Sample("가금류 간식", "snack", 6000, ingredient="가금류"),
    "trip/large.svg": Sample("부드러운 연어 간식 120g", "snack", 18000, ingredient="연어",
                             code="salmon", texture="soft", grams=120),
    "trip/small.svg": Sample("부드러운 연어 간식 40g", "snack", 8000, ingredient="연어",
                             code="salmon", texture="soft", grams=40),
}


class Owned(ApiModel):
    verdict: str
    slack_cm: float | None
    blanket: bool
    rejected_snack: str | None


class Profile(ApiModel):
    name: str
    chest_cm: float
    neck_cm: float
    back_cm: float
    weight_kg: float
    grooming_weeks: int = 6
    measured_months: int = 2
    allergies: list[str]


class Quote(ApiModel):
    vest: Choice
    snack: Choice
    total: int
    replacement: Choice | None


class Request(ApiModel):
    action: Literal["profile", "owned", "vest", "snack", "quote", "confirm"]
    chest_cm: float = Field(gt=0, le=200)
    budget: int = Field(gt=0)
    vest_id: UUID | None = None
    snack_id: UUID | None = None
    expected_total: int | None = None
    vest_price: int | None = None


def _profile(db, owner, chest=None):
    ids = db.scalars(select(Pet.id).where(Pet.user_id == owner)).all()
    if len(ids) != 1:
        raise HTTPException(409, "시연용 프로필을 확인해 주세요.")
    pet = get_pet(db, owner, ids[0])
    return pet.model_copy(update={"chest_cm": chest}) if chest is not None else pet


def _history(db, owner, pet):
    for row in experiences(db, owner, pet.pet_id):
        if (row.answers or {}).get("appetite") == "none":
            product = db.get(Product, row.product_id)
            sample = CATALOG.get(product.s3_key)
            if sample and sample.category == "snack":
                return product.name, row.content, sample.texture
    return None


def assess_owned(db, owner, chest):
    pet = _profile(db, owner, chest)
    purchases = db.execute(
        select(Product, OrderItem.option_id).join(OrderItem, OrderItem.product_id == Product.id)
        .join(Order, OrderItem.order_id == Order.id)
        .where(Order.user_id == owner, OrderItem.status == "delivered",
               Product.s3_key.in_(CATALOG))
    )
    blanket = False
    fit = None
    for product, option_id in purchases:
        sample = CATALOG[product.s3_key]
        if not sample.owned:
            continue
        if product.category == "living":
            blanket = True
        if product.category == "clothes" and (detail := get_product(db, product.id)):
            fit = next((c for c in evaluate_options(pet, detail) if c.option_id == option_id), None)
    past = _history(db, owner, pet)
    rejected = f"{past[0]}: {past[1] or '안 먹었어요'}" if past else None
    return Owned(verdict=fit.verdict if fit else "unknown", slack_cm=fit.slack_cm if fit else None,
                 blanket=blanket, rejected_snack=rejected)


def choices(db, owner, chest, kind):
    pet = _profile(db, owner, chest)
    category = "clothes" if kind == "vest" else "snack"
    past = _history(db, owner, pet) if kind == "snack" else None
    rows = []
    for product in db.scalars(select(Product).where(
        Product.s3_key.in_(CATALOG), Product.category == category
    )):
        sample = CATALOG[product.s3_key]
        if sample.owned or not (detail := get_product(db, product.id)):
            continue
        for option in evaluate_options(pet, detail):
            # 안 먹었던 식감은 후순위. 같은 조건이라면 단위 가격을 비교한다.
            penalty = bool(past and past[2] and sample.texture == past[2])
            rows.append((penalty, option.price / (sample.grams or 1), option))
    return [row[2] for row in sorted(rows, key=lambda r: (r[0], r[1], r[2].name))]


def quote_pair(db, owner, chest, budget, vest_id):
    vest = next((v for v in choices(db, owner, chest, "vest")
                 if v.option_id == vest_id and v.verdict == "fit"), None)
    safe = [s for s in choices(db, owner, chest, "snack") if s.verdict == "safe"]
    if not vest or not safe:
        raise HTTPException(409, "선택한 옷이나 간식의 재고·적합성을 확인할 수 없어요.")
    snack = safe[0]
    total = vest.price + snack.price
    replacement = affordable_alternative([vest], safe[1:], budget) if total > budget else None
    return Quote(vest=vest, snack=snack, total=total, replacement=replacement)


def confirm_pair(db, owner, chest, budget, vest_id, snack_id, expected_total, vest_price=None):
    quote = quote_pair(db, owner, chest, budget, vest_id)
    snack = quote.replacement or quote.snack
    if snack.option_id != snack_id or quote.vest.price + snack.price != expected_total:
        raise HTTPException(409, "제안이 바뀌었어요. 다시 선택해 주세요.")
    return verify_selection([quote.vest, snack], {
        vest_id: quote.vest.price if vest_price is None else vest_price, snack_id: snack.price,
    }, budget)


def run_request(db, owner, request: Request):
    user = db.get(User, owner)
    if not user or user.email != DEMO_EMAIL:
        raise HTTPException(403, "시연 계정으로 로그인해 주세요.")
    if request.action == "profile":
        pet = _profile(db, owner)
        return Profile(name=pet.name, chest_cm=pet.chest_cm, neck_cm=pet.neck_cm,
                       back_cm=pet.back_cm, weight_kg=pet.weight_kg,
                       allergies=[a.name for a in pet.allergies])
    args = (db, owner, request.chest_cm)
    if request.action == "owned":
        return assess_owned(*args)
    if request.action in ("vest", "snack"):
        return choices(*args, request.action)
    if request.action == "quote":
        return quote_pair(*args, request.budget, request.vest_id)
    if request.vest_price is None:
        raise HTTPException(422, "옵션 가격을 확인해 주세요.")
    return confirm_pair(*args, request.budget, request.vest_id, request.snack_id,
                        request.expected_total, request.vest_price)
