"""품절 상담에서 직전 제안과 현재 후보를 대조하고 승인 또는 새 제안을 결정한다."""

from collections.abc import Callable
from uuid import UUID

from fastapi import HTTPException

from app.pets.schemas import PetRead
from app.recommendations.io.structured_response import ShoppingAnswer
from app.recommendations.policies.search_conditions.scope import (
    SearchState,
    TurnContext,
    _is_valid_quote,
)
from app.recommendations.policies.stock_replacement.candidates import (
    PendingStockQuestion,
    StockAlternative,
    StockSearch,
)
from app.recommendations.schemas import (
    RecommendationResultView,
    Replacement,
    ReplacementConfirmation,
    ShoppingRow,
)
from app.recommendations.turn_state import ShoppingTurn, TurnDraft

ReadStockCards = Callable[[UUID, UUID, StockSearch, PetRead | None], list[StockAlternative]]


def stock_response_for_turn(turn: ShoppingTurn, output: ShoppingAnswer) -> ShoppingAnswer:
    """같은 턴에 조건이 달라지면 이전 제안에 대한 동의를 사용할 수 없다."""
    if turn.changes and output.stock_action == "accept":
        return output.model_copy(update={"stock_action": None})
    return output


def resolve_replacement_status(
    stock: StockSearch | None, answer: TurnDraft, cards: list[StockAlternative],
    model_cards: list[StockAlternative] | None, prior_question: PendingStockQuestion | None,
    output: ShoppingAnswer | None,
) -> tuple[Replacement | None, bool]:
    if not stock:
        return None, False

    replacement = _replacement_view(stock, cards, None)
    unavailable = stock.opened and replacement is None
    if (
        unavailable and answer.result is None and output and output.action == "reply"
        and not (output.safety or output.stock_action or answer.asked_chest)
    ):
        _refresh_replacement_reply(stock, answer, cards, model_cards, prior_question)
    return replacement, unavailable


def _refresh_replacement_reply(
    stock: StockSearch, answer: TurnDraft, cards: list[StockAlternative],
    model_cards: list[StockAlternative] | None, prior_question: PendingStockQuestion | None,
) -> None:
    """모델 조회 이후 제안이 만료됐다면 현재 구매 가능한 후보를 안내한다."""
    current = stock.preferred_replacement(cards)
    if current is None:
        answer.reply = "지금 교체할 수 있는 후보가 없어요."
    elif current not in (model_cards or []) or (
        prior_question and prior_question.kind == "replace"
        and not any(prior_question.matches_replacement(card) for card in cards)
    ):
        answer.reply = (
            f"현재 교체 후보는 {current.product.name} ({current.option.name})예요. "
            f"개당 {current.unit_price:,}원이고, 기존 교체안은 다시 확인해야 해요."
        )


def prepare_stock_view(
    metadata: dict, product_id: UUID, option_id: UUID, quantity: int,
) -> StockSearch:
    """기존 검색 조건을 이어받고 새 열람 질문 전에 이전 교체 승인을 만료시킨다."""
    stock = StockSearch(
        product_id=product_id, option_id=option_id, quantity=quantity,
        **metadata.pop("table", {}),
    )
    if metadata.get("stock"):
        old = StockSearch.model_validate(metadata["stock"])
        if (old.product_id, old.option_id, old.quantity) == (product_id, option_id, quantity):
            stock = old
        else:
            stock.allergies = old.allergies
            stock.weight_change = old.weight_change
            stock.chest_cm = old.chest_cm
            stock.searches = old.searches
            stock.active_key = old.active_key
            stock.candidates = old.candidates
            stock.selected = {k: v for k, v in old.selected.items() if k != "stock"}

    state = SearchState.model_validate(metadata)
    stock.allergies = list(dict.fromkeys([*stock.allergies, *state.retained_ingredients()]))
    stock.pending = "view"
    stock.proposed = stock.approved = None
    stock.approval_id = None
    return stock


def _apply_stock_changes(
    context: TurnContext, stock: StockSearch, output: ShoppingAnswer,
    question: PendingStockQuestion, names: list[str],
    unknown_ingredients: Callable[[list[str]], list[str]],
) -> TurnDraft | None:
    """안전 제한은 즉시 추가한다. 해제는 직전 정정 질문의 대상에만 허용한다."""
    if output.safety:
        return None
    if old := output.corrected_allergy_quote:
        if context.session_pet and any(a.name == old for a in context.session_pet.allergies):
            return TurnDraft("기존 알레르기는 유지했어요. 변경 카드나 프로필에서 확인해 주세요.")
        if (old in stock.allergies and old not in names and _is_valid_quote(old, context.message)
                and names and not unknown_ingredients(names)):
            stock.pending = "correction"
            stock.correction = old
            return TurnDraft(
                f"{', '.join(names)} 제외를 반영했어요. 이번 대화의 {old} 제외만 해제할까요?"
            )
        return TurnDraft("기존 제한은 유지했어요. 정정할 원료와 새로 피할 원료를 알려 주세요.")
    if output.is_unconditional_acceptance():
        stock.confirm_correction(question)
    return None


def resolve_stock_reply(
    context: TurnContext, stock: StockSearch, output: ShoppingAnswer,
    *, read_cards: ReadStockCards, unknown_ingredients: Callable[[list[str]], list[str]],
    new_allergies: list[str] | None = None,
) -> TurnDraft | None:
    question = stock.consume_question()
    names = new_allergies or []
    clarification = _apply_stock_changes(
        context, stock, output, question, names, unknown_ingredients,
    )
    if clarification:
        return clarification

    # 진료 안내와 일반 대화는 _finish_turn()에서 처리한다.
    if output.safety or (not output.stock_action and not names):
        return None
    # 가격 질문 등으로 이전 승인은 만료된다. 다시 요청한 경우에만 새 제안을 만든다.
    reoffer = stock.opened and output.stock_action == "reoffer"
    if not question.kind and not names and not reoffer:
        return TurnDraft("지금 확인을 기다리는 교체 제안이 없어요.")
    if output.stock_action == "decline":
        return TurnDraft("교체하지 않을게요.")
    if (stock.allergies or names) and unknown_ingredients([*stock.allergies, *names]):
        return TurnDraft("원료를 확인할 수 없어 교체를 보류했어요. 원료명을 확인해 주세요.")

    cards = read_cards(context.user_id, context.pet_id, stock, context.session_pet)
    return _decide_stock_replacement(
        context.pet_id, stock, question, cards,
        accept=not names and output.is_unconditional_acceptance(), names=names,
    )


def _decide_stock_replacement(
    pet_id: UUID, stock: StockSearch, question: PendingStockQuestion,
    cards: list[StockAlternative], *, accept: bool, names: list[str] | None = None,
) -> TurnDraft:
    stock.remember_cards(cards)
    result = RecommendationResultView(pet_id=pet_id)
    stock.opened = True
    for card in cards:
        getattr(result, card.product.bucket).append(card.product)

    if accept:
        agreed = next((card for card in cards if question.matches_replacement(card)), None)
        if agreed and stock.approve_replacement(question, agreed):
            return TurnDraft("교체 요청을 확인했어요. 아직 장바구니는 바뀌지 않았어요.",
                             result=result, stock_cards=cards)

    best = stock.preferred_replacement(cards)
    if not best:
        return TurnDraft("지금 교체할 수 있는 후보가 없어요.", result=result, stock_cards=cards)

    reply = _propose_replacement(stock, best, len(result.needs_check))
    if names:
        reply = f"{', '.join(names)} 제외 조건을 반영했어요. {reply}"
    return TurnDraft(reply, result=result, stock_cards=cards)


def _propose_replacement(stock: StockSearch, best: StockAlternative, needs_check: int) -> str:
    stock.pending = "replace"
    stock.proposed = best.replacement_target
    reasons = []
    if stock.allergies:
        reasons.append(f"{', '.join(stock.allergies)} 제외 조건을 반영했어요.")
    if needs_check:
        reasons.append(f"확인이 필요한 후보 {needs_check}개는 보류했어요.")
    reasons.append(
        f"품절된 {best.source_name} {stock.quantity}개를 {best.product.name} ({best.option.name}) "
        f"{stock.quantity}개로 바꿀까요? {best.source_price * stock.quantity:,}원 → "
        f"{best.unit_price * stock.quantity:,}원"
    )
    return " ".join(reasons)


def _replacement_view(
    stock: StockSearch, cards: list[StockAlternative], revision: str | None,
) -> Replacement | None:
    approved = stock.approved if stock.approval_id else None
    question = stock.current_question()
    offer = None if approved else next((c for c in cards if question.matches_replacement(c)), None)
    target = approved or (offer.replacement_target if offer else None)
    if target is None:
        return None
    return Replacement(
        source_product_id=stock.product_id, source_option_id=stock.option_id,
        quantity=stock.quantity, product_id=target[0], option_id=target[1],
        unit_price=target[2], approved=approved is not None,
        approval_id=stock.approval_id if approved else None,
        offer_revision=revision if offer else None,
        option_name=offer.option.name if offer else None,
    )


def confirm_replacement(
    pet_id: UUID, stock: StockSearch | None, confirmation: ReplacementConfirmation,
    revision: str, table: list[ShoppingRow], cards: list[StockAlternative],
) -> TurnDraft:
    if (
        stock is None or confirmation.offer_revision != revision
        or stock.pending != "replace" or stock.proposed != (
            confirmation.product_id, confirmation.option_id, confirmation.unit_price,
        )
        or (stock.product_id, stock.option_id, stock.quantity) != (
            confirmation.source_product_id, confirmation.source_option_id,
            confirmation.quantity,
        )
    ):
        raise HTTPException(409, "교체안이 바뀌었어요. 다시 확인해 주세요.")

    draft = _decide_stock_replacement(
        pet_id, stock, stock.consume_question(), cards, accept=True,
    )
    stock_row = next((row for row in table if row.key == "stock"), None)
    if stock_row and stock.approved:
        stock_row.selected_ids = [stock.approved[0]]
        stock_row.selected_option_id = stock.approved[1]
    return draft
