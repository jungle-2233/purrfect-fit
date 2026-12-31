"""AI에게 물은 말에 답한다.

검토한 근거 자료가 아직 없어, 위험한 말만 가려내고 나머지는 모른다고 답한다.
"""

import re

# shortcut: 낱말로만 위험을 가려낸다. 수의사가 검토한 목록이 아니다.
# AI 답변을 붙일 때 AI의 판단을 더한다
_URGENT = re.compile(
    r"(^|\s)피(를|가|도)?(\s|$)|피똥|혈변|혈뇨|늘어[져지졌]|경련|발작|숨|의식|기절|쓰러|못\s*일어"
)
_TOXIC = re.compile(r"초콜릿|포도|양파|자일리톨")
_EATEN = re.compile(r"먹었|먹은|삼켰|삼킨")

URGENT_ANSWER = "지금 바로 병원에 전화해 주세요. 가는 동안 증상이 시작된 시각을 적어 두세요."
UNKNOWN_ANSWER = "제가 가진 자료로는 알 수 없어요. 수의사에게 물어보시는 게 좋아요."


def is_urgent(question: str) -> bool:
    if _URGENT.search(question):
        return True
    return bool(_TOXIC.search(question) and _EATEN.search(question))
