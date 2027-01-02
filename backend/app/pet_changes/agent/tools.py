from asyncio import to_thread
from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated

from pydantic import Field
from pydantic_ai import RunContext
from sqlalchemy.orm import Session

from .application import ChangeTurn, apply_reported_changes
from .reported import ReportedChange


@dataclass(frozen=True)
class ChangeTools[D]:
    state: Callable[[D], ChangeTurn]
    session_factory: Callable[[], type[Session]]
    on_verified: Callable[[D, ChangeTurn], None] | None = None
    on_question: Callable[[D], None] | None = None

    async def record_pet_changes(
        self, ctx: RunContext[D], changes: list[ReportedChange],
        corrected_allergy: Annotated[str | None, Field(
            description="잘못 말한 기존 알레르기 원료명. 해제 승인이 아니다.",
            min_length=1, max_length=100,
        )] = None,
    ) -> dict:
        """새 변화나 기존 알레르기 정정이 있을 때만 호출한다."""
        state = self.state(ctx.deps)
        result = await to_thread(
            apply_reported_changes, state, changes, corrected_allergy, self.session_factory(),
        )
        if state.measurement_question is not None:
            if self.on_question:
                self.on_question(ctx.deps)
        elif self.on_verified:
            self.on_verified(ctx.deps, state)
        return result
