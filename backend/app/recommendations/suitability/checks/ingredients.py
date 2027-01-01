from collections.abc import Callable

from app.pets.schemas import PetRead
from app.products.ingredients import normalize_name, read_ingredients
from app.products.schemas import ProductDetail
from app.recommendations.schemas import AllergyJudgmentView
from app.recommendations.suitability.contracts import AllergyResult, ProductRecord
from app.snack_verdicts.service import EDIBLE
from app.snack_verdicts.service import judge_allergy as judge_snack_product


def allergy_judgment_view(
    product: ProductDetail, pet: PetRead | None, allergy: AllergyResult, extra_excluded: list[str],
) -> AllergyJudgmentView:
    profile = pet if product.category in EDIBLE else None
    return AllergyJudgmentView(
        status=allergy.status,
        registered_status=profile.allergy_status if profile else None,
        matched_ingredients=allergy.matched_ingredients,
        unknown_ingredients=allergy.unknown_ingredients,
        reason=allergy.reason,
        reason_code=allergy.reason_code,
        checked_allergies=(
            [item.name for item in profile.allergies]
            if profile and allergy.status == "safe" else []
        ),
        checked_exclusions=extra_excluded if allergy.status == "safe" else [],
    )


def judge_shopping_allergy(
    record: ProductRecord, pet: PetRead | None, extra: list[str],
    get_aliases: Callable[[], dict[str, str]],
) -> AllergyResult:
    if record.detail.category not in EDIBLE or not extra:
        return judge_registered_allergy(record.detail, pet)

    aliases = get_aliases()
    verdict = judge_recommendation_allergy(record, pet, extra, aliases)
    if verdict.status == "safe" and any(normalize_name(name) not in aliases for name in extra):
        return AllergyResult(status="unknown", reason="제외 원료를 확인할 수 없습니다.")
    return verdict


def judge_recommendation_allergy(
    record: ProductRecord,
    pet: PetRead | None,
    extra_excluded_names: list[str],
    alias_map: dict[str, str],
) -> AllergyResult:
    """공식 등록 알레르기 판정과 이번 요청의 제외 원료를 합친다."""
    product = record.detail
    registered = judge_registered_allergy(product, pet)
    if not extra_excluded_names or (
        product.category not in EDIBLE and not (product.ingredients or product.raw_ingredients)
    ):
        return registered

    requested = _judge_requested_exclusions(product, extra_excluded_names, alias_map)
    if requested is None:
        return registered
    if requested.status == "has":
        matched = list(
            dict.fromkeys(registered.matched_ingredients + requested.matched_ingredients)
        )
        return AllergyResult(
            status="has",
            matched_ingredients=matched,
            reason=f"알레르기/제외 원료 포함: {', '.join(matched)}",
        )
    if registered.status == "not_applicable" or (
        registered.status == "safe" and requested.status == "unknown"
    ):
        return requested
    return registered


def judge_registered_allergy(product: ProductDetail, pet: PetRead | None) -> AllergyResult:
    if product.category not in EDIBLE:
        return AllergyResult(status="not_applicable", reason="원료 판정 대상이 아닌 상품입니다.")
    if pet is None:
        return AllergyResult(
            status="unknown", reason="반려동물을 선택하면 알레르기를 확인할 수 있습니다."
        )

    verdict = judge_snack_product(pet, product)
    if verdict.verdict == "has":
        return AllergyResult(
            status="has",
            matched_ingredients=[
                row.raw_name for row in verdict.ingredients if row.verdict == "has"
            ],
            reason=f"알레르기 원료 포함: {', '.join(verdict.allergens)}",
        )
    if verdict.verdict == "safe":
        reason = (
            "등록된 알레르기 없음"
            if pet.allergy_status == "none"
            else "확인된 알레르기 원료 없음"
        )
        return AllergyResult(status="safe", reason=reason)

    reasons = {
        "pet_allergy_unknown": "강아지 알레르기 정보가 등록되지 않았습니다.",
        "no_ingredients": "상품 원료 정보를 확인할 수 없습니다.",
        "unlisted_allergy": "사전에 없는 알레르기 항목이 있어 원료표를 직접 확인해 주세요.",
        "unread_ingredient": "상품 원료 표기를 확인할 수 없습니다.",
        "egg_with_chicken": "닭 알레르기가 있어 계란 원료는 보호자 확인이 필요합니다.",
    }
    unknown: list[str] = []
    if verdict.reason == "no_ingredients":
        unknown = ["원료 미기재"]
    elif verdict.reason in ("unread_ingredient", "egg_with_chicken"):
        unknown = [row.raw_name for row in verdict.ingredients if row.verdict == "unknown"]
    return AllergyResult(
        status="unknown",
        unknown_ingredients=unknown,
        reason=reasons.get(verdict.reason or "", "원료 알레르기를 확인할 수 없습니다."),
        reason_code=verdict.reason,
    )


def _judge_requested_exclusions(
    product: ProductDetail, extra_excluded_names: list[str], alias_map: dict[str, str]
) -> AllergyResult | None:
    target_codes: set[str] = set()
    target_names: set[str] = set()
    for raw_excl in extra_excluded_names:
        norm = normalize_name(raw_excl)
        if not norm:
            continue
        resolved = alias_map.get(norm)
        if resolved:
            target_codes.add(resolved)
        target_names.add(norm)

    if not target_names:
        return None

    if product.ingredients:
        entries = [(ing.ingredient_code, ing.raw_name) for ing in product.ingredients]
    elif product.raw_ingredients and product.raw_ingredients.strip():
        parsed = read_ingredients(product.raw_ingredients, alias_map)
        entries = [(row.ingredient_code, row.raw_name) for row in parsed]
    else:
        return AllergyResult(
            status="unknown",
            unknown_ingredients=["원료 미기재"],
            reason="상품 원료 정보를 확인할 수 없습니다.",
            reason_code="no_ingredients",
        )

    if not entries:
        return AllergyResult(
            status="unknown",
            unknown_ingredients=[product.raw_ingredients or "원료 미기재"],
            reason="상품 원료 표기를 확인할 수 없습니다.",
            reason_code="unread_ingredient",
        )

    matched: list[str] = []
    unknown: list[str] = []
    has_chicken_egg_check = False

    for code, raw_name in entries:
        norm = normalize_name(raw_name)
        resolved = code or (alias_map.get(norm) if norm else None)
        if (resolved is not None and resolved in target_codes) or norm in target_names:
            matched.append(raw_name)
        elif resolved is None:
            unknown.append(raw_name)
        elif "chicken" in target_codes and resolved == "egg":
            has_chicken_egg_check = True
            unknown.append(raw_name)

    if matched:
        return AllergyResult(
            status="has",
            matched_ingredients=matched,
            reason=f"알레르기/제외 원료 포함: {', '.join(matched)}",
        )
    if has_chicken_egg_check:
        return AllergyResult(
            status="unknown",
            unknown_ingredients=unknown,
            reason="닭 알레르기가 있어 계란 원료는 보호자 확인이 필요합니다.",
            reason_code="egg_with_chicken",
        )
    if unknown:
        return AllergyResult(
            status="unknown",
            unknown_ingredients=unknown,
            reason=f"미확인 원료 표기: {', '.join(unknown)}",
            reason_code="unread_ingredient",
        )
    return AllergyResult(status="safe", reason="확인된 요청 제외 원료 없음")


def has_required_ingredients(
    product: ProductRecord, names: list[str], aliases: dict[str, str],
) -> bool:
    detail = product.detail
    if detail.category not in EDIBLE:
        return False

    ingredients = detail.ingredients or read_ingredients(detail.raw_ingredients or "", aliases)
    codes = {
        row.ingredient_code or aliases.get(normalize_name(row.raw_name)) for row in ingredients
    }
    codes.discard(None)
    return all(aliases.get(normalize_name(name)) in codes for name in names)
