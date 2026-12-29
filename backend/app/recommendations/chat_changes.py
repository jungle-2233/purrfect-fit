"""검색 전에 보호자가 직접 단정한 변화만 이번 대화에 적용한다."""

import re
from datetime import datetime
from uuid import UUID

from app.pet_changes.schemas import ChangeInput
from app.pets.service import KST

_WEIGHT = re.compile(
    r"(?:(?:요즘|최근에?|얼마 전에)\s*)?(?:살|체중|몸무게)(?:이|가|은|는)?\s*"
    r"(?:(?:좀|조금|많이|너무)\s*)?"
    r"(빠졌|줄었|늘었|쪘|불었|감소했|증가했)(?:어|어요|다|습니다|고|는데|네|네요)?"
)
_MEASURE = re.compile(
    r"(?:(오늘|방금)\s*(?:재(?:보니|니까|봤는데)\s*)?)?"
    r"(목둘레|가슴둘레|등길이|체중|몸무게)(?:이|가|은|는)?\s*"
    r"(\d{1,3}(?:\.\d+)?)\s*(cm|센티|센티미터|kg|킬로|킬로그램)(?:야|이야|예요|입니다)?",
    re.IGNORECASE,
)
_FIELDS = {"목둘레": "neck_cm", "가슴둘레": "chest_cm", "등길이": "back_cm",
           "체중": "weight_kg", "몸무게": "weight_kg"}
_ALLERGY = re.compile(
    r"([가-힣a-zA-Z]+)\s*알레르기(?:가|는)?\s*(?:생겼|있)(?:어|어요|다|습니다|고|는데|대|야)?"
)


def stated_changes(
    session_id: UUID, pet_name: str, message: str, *, chest_reply: float | None = None,
) -> list[ChangeInput]:
    """질문·부정·추정과 상품의 규격은 기록하지 않는다. 날짜는 명시한 경우만 쓴다."""
    if chest_reply is not None:
        return [ChangeInput(session_id=session_id, kind="chest_cm", quote=message,
                            value=chest_reply, happened_on=datetime.now(KST).date())]

    changes = []
    for clause in re.split(r"[!,。\n]|(?<!\d)\.|\.(?!\d)|(?<=고)\s+|(?<=는데)\s+", message):
        quote = clause.strip()
        text = re.sub(rf"^(?:우리\s+)?{re.escape(pet_name)}(?:가|이|는|은)?\s+", "", quote)
        if weight := _WEIGHT.fullmatch(text):
            kind = "weight_loss" if weight[1] in ("빠졌", "줄었", "감소했") else "weight_gain"
            changes.append(ChangeInput(session_id=session_id, kind=kind, quote=quote))
        elif allergy := _ALLERGY.fullmatch(text):
            changes.append(ChangeInput(session_id=session_id, kind="allergy", quote=quote,
                                       name=allergy[1]))
        elif measure := _MEASURE.fullmatch(text):
            kind = _FIELDS[measure[2]]
            is_cm = measure[4].lower() in ("cm", "센티", "센티미터")
            if is_cm == kind.endswith("_cm") and float(measure[3]) > 0:
                changes.append(ChangeInput(
                    session_id=session_id, kind=kind, value=float(measure[3]), quote=quote,
                    happened_on=datetime.now(KST).date() if measure[1] else None,
                ))
    return changes
