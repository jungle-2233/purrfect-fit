"""쇼핑과 변화 상담을 함께 실행할 때의 요청 상태와 출력 검증."""

from dataclasses import InitVar, dataclass, field

from pydantic_ai import RunContext

from app.pet_changes.agent.application import ChangeTurn
from app.pet_changes.schemas import ChangeRead
from app.recommendations.io.structured_response import ShoppingAnswer
from app.recommendations.policies.pet_changes.application import refresh_after_change
from app.recommendations.policies.recommendation_selection.checks import validate_selection
from app.recommendations.turn_state import ShoppingTurn
from app.reservations.agent.tools import PlaceSearchContext
from app.walks.context import WalkContext


@dataclass
class ShoppingConversation(ShoppingTurn):
    """변화 검증을 기다리는 동안 상품 조회와 기존 후보 확정을 함께 막는다."""

    known_changes: InitVar[list[ChangeRead] | None] = None
    change: ChangeTurn = field(init=False)
    place_search_context: PlaceSearchContext | None = None
    place_pet_confirmation: str | None = field(default=None, init=False)
    place_search_results: dict[str, list[dict]] = field(default_factory=dict, init=False)
    walk: WalkContext | None = None  # 산책 모임에서 시작한 대화일 때만 있다

    def __post_init__(self, known_changes: list[ChangeRead] | None = None) -> None:
        super().__post_init__()
        context = self.context
        # PetRead의 선호·알레르기 목록까지 분리해 쇼핑에서 검증 원본을 바꿀 수 없게 한다.
        profile = context.session_pet.model_copy(deep=True) if context.session_pet else None
        self.change = ChangeTurn(
            context.user_id, context.pet_id, self.session_id, context.message,
            session_pet=profile, known_changes=known_changes or [],
            asked_measurement=self.asked_measurement, remeasure=context.remeasure,
            previous_chest_cm=context.previous_chest_cm,
        )

    @property
    def can_search(self) -> bool:
        return not self.change.awaiting_change_validation


def share_verified_profile(turn: ShoppingConversation, change: ChangeTurn) -> None:
    """쇼핑에 필요한 판정 근거만 전달한다. 변화 기록과 원문은 ChangeTurn에 남는다."""
    if change.session_pet is None:
        raise ValueError("검증한 프로필이 없습니다.")

    refresh_after_change(
        turn, pet=change.session_pet.model_copy(deep=True),
        previous_chest_cm=change.previous_chest_cm,
        remeasure=change.remeasure,
        applied_change_kinds=tuple(c.kind for c in change.changes),
        added_allergies=tuple(c.name for c in change.changes if c.name),
        correction=change.allergy_correction.copy() if change.allergy_correction else None,
    )


def validate_product_ids(
    ctx: RunContext[ShoppingConversation], output: ShoppingAnswer,
) -> ShoppingAnswer:
    turn = ctx.deps
    # 실측 제안이 생략되어도 검증 중인 변화가 있으면 이전 후보를 확정할 수 없다.
    if not output.safety:
        question = turn.change.validate_question(output.measurement_target)
        if question:
            return ShoppingAnswer(action="ask", reply=question.reply)
    return validate_selection(turn, output)
