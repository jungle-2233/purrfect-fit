from typing import Literal


def safety_notice(safety: Literal["urgent", "medical"]) -> str:
    if safety == "urgent":
        return "즉시 동물병원에 연락해 진료를 받아 주세요. 응급 상황일 수 있어요."
    return "진단이나 치료, 약 사용은 아이의 상태를 아는 수의사와 상의해 주세요."
