"""새 변화만 도구로 받고 현재값과 발화 전 이력은 별도 상태로 공개한다."""

from pydantic_ai import RunContext
from pydantic_ai.capabilities import Capability

from .instructions import CHANGE_ACTIONS
from .profile import profile_state
from .tools import ChangeTools


def pet_changes[D](tools: ChangeTools[D]) -> Capability[D]:
    changes = Capability(id="pet_changes", instructions=CHANGE_ACTIONS)
    changes.tool(sequential=True)(tools.record_pet_changes)

    @changes.state(authority="none")
    def profile(ctx: RunContext[D]) -> dict | None:
        turn = tools.state(ctx.deps)
        if turn.session_pet is None:
            return None
        return profile_state(turn.session_pet, turn.remeasure)

    @changes.state(authority="none")
    def previous_changes(ctx: RunContext[D]) -> list[dict] | None:
        known = tools.state(ctx.deps).known_changes
        if not known:
            return None
        return [
            change.model_dump(
                mode="json", exclude_none=True,
                include={"kind", "value", "name", "is_saved", "happened_on"},
            )
            for change in known
        ]

    return changes
