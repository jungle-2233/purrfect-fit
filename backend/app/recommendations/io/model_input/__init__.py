"""서비스와 평가 스크립트가 공유하는 모델 지침과 입력 구성."""

from .instructions import (
    CARD_GUIDANCE,
    DECISION_POLICY,
    GUARDRAILS,
    REPLY_STYLE,
    ROLE,
    SHOPPING_ACTIONS,
    SHOPPING_INSTRUCTIONS,
    SHOPPING_POLICY,
    profile_prompt,
    turn_prompt,
)

__all__ = [
    "CARD_GUIDANCE", "DECISION_POLICY", "GUARDRAILS", "REPLY_STYLE", "ROLE",
    "SHOPPING_ACTIONS", "SHOPPING_INSTRUCTIONS", "SHOPPING_POLICY",
    "profile_prompt", "turn_prompt",
]
