"""쇼핑이 소유하는 대화 상태. 대화 자체의 수명과 충돌 검사는 공통 저장소가 맡는다."""


from app.pet_agent.runtime.conversation import (
    Chat,
    PostgresConversationStore,
    _open_store,
    chat_pool,
    load_chat,
    save_chat,
    store_turn,
)
from app.pet_changes.agent.application import previous_measurement
from app.recommendations.policies.search_conditions.scope import SearchState
from app.recommendations.policies.shopping_table.rows import ShoppingTable
from app.recommendations.policies.stock_replacement.candidates import StockSearch
from app.recommendations.turn_state import ShoppingTurn, TurnDraft

__all__ = [
    "Chat", "PostgresConversationStore", "_open_store", "chat_pool", "load_chat",
    "save_chat", "store_turn", "previous_measurement", "journey_metadata", "turn_metadata",
]


def _unrecognized_fields(saved: object, schema: type[ShoppingTable]) -> dict:
    # 모르는 필드는 모델에 공개하거나 판정에 쓰지 않고 같은 기록에만 돌려놓는다.
    if not isinstance(saved, dict):
        return {}
    return {k: v for k, v in saved.items() if k not in schema.model_fields}


def journey_metadata(
    journey: ShoppingTable, state: SearchState, *, stored: dict[str, object],
) -> dict:
    # 표의 추천 자격은 변할 수 있다. 사용자가 유지한 예산 줄은 저장 시에만 다시 합친다.
    budget = journey.budget_selection
    if budget is not None:
        lines = [
            line for line in budget.lines if line.key in journey.searches and line.key != "stock"
        ]
        selected = {key: ids.copy() for key, ids in journey.selected.items()}
        for line in lines:
            picked = selected.setdefault(line.key, [])
            if line.product_id not in picked:
                picked.append(line.product_id)
        journey = journey.model_copy(update={"selected": selected})
        budget = budget.model_copy(update={"lines": lines})
    budget_metadata = {"budget_selection": budget.model_dump(mode="json")} if budget else {}
    if not isinstance(journey, StockSearch):
        unknown = _unrecognized_fields(stored.get("table"), ShoppingTable)
        table = journey.model_dump(mode="json", exclude={"budget_selection"})
        return {"table": {**unknown, **table, **budget_metadata}}

    # 구매 제외는 검색 상태에만 저장한다. 출처를 모르는 구버전 제한은 보존한다.
    unknown = _unrecognized_fields(stored.get("stock"), StockSearch)
    stock = journey.model_dump(mode="json", exclude={"allergies", "budget_selection"})
    limits = state.retained_ingredients()
    legacy = [name for name in journey.allergies if name not in limits]
    if legacy:
        stock["allergies"] = legacy
    metadata = {"stock": {**unknown, **stock, **budget_metadata}}
    if table := _unrecognized_fields(stored.get("table"), ShoppingTable):
        metadata["table"] = table
    return metadata


def turn_metadata(
    turn: ShoppingTurn, journey: ShoppingTable, answer: TurnDraft, *,
    previous: dict[str, object] | None = None,
) -> dict:
    # 이번 발화가 교체하는 상태만 비운다. 전체 병합은 끝난 제안과 구형 질문을 되살린다.
    owned = {*SearchState.model_fields, "stock", "table", "asked_measurement", "asked_chest"}
    stored = previous or {}
    metadata = {k: v for k, v in stored.items() if k not in owned}
    metadata.update(turn.state.model_dump(mode="json"))
    if answer.asked_measurement:
        metadata["asked_measurement"] = answer.asked_measurement
    if turn.stock or journey.searches or journey.budget_selection is not None:
        metadata.update(journey_metadata(journey, turn.state, stored=stored))
    elif unknown := _unrecognized_fields(stored.get("table"), ShoppingTable):
        metadata["table"] = unknown
    return metadata
