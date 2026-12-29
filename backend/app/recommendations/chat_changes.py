"""모델이 보고한 변화의 근거와 단위를 확인한다. 발화의 의미는 모델이 판단한다."""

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
    quote: Words
    value: Positive | None = None
    name: Words | None = None
    today_quote: Words | None = None
    corrects_value: Positive | None = Field(
        default=None, description="같은 실측의 숫자를 바로잡을 때만 정정 전 값. 새 측정이면 null.",
    )
    answers_current_measurement: bool = Field(
        default=False,
        description=(
            "직전 실측 질문(measurement_target)에 지금 잰 값으로 답하면 true. "
            "숫자와 단위만 답해도 포함하며, 과거 값이나 추정이면 false."
        ),
    )

    def verified(
        self, session_id: UUID, message: str, *, asked_chest: bool = False,
        previous: ChangeRead | None = None,
    ) -> ChangeInput:
        if self.quote not in message or (self.name and self.name not in self.quote):
            raise ValueError("이번 발화와 원료명 인용이 일치하지 않습니다.")
        if self.answers_current_measurement and (not asked_chest or self.kind != "chest_cm"):
            raise ValueError("직전에 요청한 가슴둘레 실측이 아닙니다.")
        if self.today_quote and (self.today_quote not in self.quote or self.value is None):
            raise ValueError("오늘 측정했다는 근거가 없습니다.")
        if self.value is not None:
            self._verify_measurement(message)

        measured_today = self.today_quote or self.answers_current_measurement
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
            session_id=session_id, kind=self.kind, quote=self.quote, name=self.name,
            value=self.value, happened_on=measured_on,
        )

    def _verify_measurement(self, message: str) -> None:
        # 인용한 실측 한 건의 숫자 전체와 바로 뒤 단위를 대조한다 (138cm ≠ 38cm).
        units = ("kg", "킬로그램", "킬로") if self.kind == "weight_kg" else ("cm", "센티")
        start = next((i for i, char in enumerate(self.quote) if char.isdecimal()), None)
        if start is None:
            raise ValueError("실측 숫자가 필요합니다.")
        offset = message.index(self.quote) + start
        if offset and (message[offset - 1].isdecimal() or message[offset - 1] in "-.,"):
            raise ValueError("실측 숫자 전체를 인용하세요.")

        end = start
        while end < len(self.quote) and (self.quote[end].isdecimal() or self.quote[end] == "."):
            end += 1
        suffix = self.quote[end:].lstrip().lower()
        if (float(self.quote[start:end]) != self.value or not suffix.startswith(units)
                or any(char.isdecimal() for char in suffix)):
            raise ValueError("실측값과 단위를 하나씩 인용하세요.")
