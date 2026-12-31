"""모델이 해석한 변화와 실제 대화 상태를 대조한다. 발화는 기록용으로만 보존한다."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.pet_changes.schemas import ChangeInput, ChangeRead, Words
from app.pets.schemas import Positive
from app.pets.service import KST

try:
    from app.pet_changes.schemas import ChangeKind
except ImportError:
    # pet_changes의 no_allergy 지원이 병합되기 전에는 기존 도구 형식만 노출한다.
    from app.pet_changes.schemas import Kind as ChangeKind

    SUPPORTS_NO_ALLERGY = False
else:
    SUPPORTS_NO_ALLERGY = True


class ReportedChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: ChangeKind
    value: Positive | None = None
    name: Words | None = None
    measured_today: bool = Field(default=False, description="오늘 잰 것으로 확인된 실측만 true.")
    corrects_value: Positive | None = Field(
        default=None, description="같은 실측의 숫자를 바로잡을 때만 정정 전 값. 새 측정이면 null.",
    )
    answers_current_measurement: bool = Field(
        default=False,
        description=(
            "직전 실측 질문(measurement_target)에 지금 잰 값으로 답하면 true. "
            "직전 가슴둘레(cm) 질문에 숫자만 답해도 포함하며, 과거 값이나 추정이면 false."
        ),
    )

    def verified(
        self, session_id: UUID, message: str, *, asked_chest: bool = False,
        previous: ChangeRead | None = None,
    ) -> ChangeInput:
        if self.answers_current_measurement and (not asked_chest or self.kind != "chest_cm"):
            raise ValueError("직전에 요청한 가슴둘레 실측이 아닙니다.")
        if self.measured_today and self.value is None:
            raise ValueError("측정일은 실측값과 함께 보내야 합니다.")

        measured_today = self.measured_today or self.answers_current_measurement
        measured_on = datetime.now(KST).date() if measured_today else None
        if self.corrects_value is not None:
            if (not previous or previous.kind != self.kind or self.value is None
                    or previous.value != self.corrects_value
                    or (measured_on and previous.happened_on
                        and measured_on != previous.happened_on)):
                raise ValueError("정정할 실측값과 측정일을 확인할 수 없습니다.")
            # 측정일을 모르는 값도 정정한다. 이번에 오늘 쟀다고 말했을 때만 오늘 날짜를 쓴다.
            measured_on = previous.happened_on or measured_on

        return ChangeInput(
            session_id=session_id, kind=self.kind, quote=message, name=self.name,
            value=self.value, happened_on=measured_on,
        )
