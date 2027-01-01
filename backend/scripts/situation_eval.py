"""합성 대화만 사용하는 이터레이션 3.1 공개 개발 평가. 실행법은 docs/pet-agent-evaluation.md."""

import asyncio
import json
import sys
from dataclasses import dataclass

from pydantic_ai import Agent

from app.core.ai import AiCallError, close_shared_models, resolve_model, run_agent_guarded
from app.recommendations.io.model_input import REPLY_STYLE, SHOPPING_POLICY
from app.recommendations.policies.product_suitability import SUITABILITY_GUIDANCE
from app.recommendations.policies.recommendation_selection.instructions import SELECTION_GUIDANCE

MODEL = "gpt-6-luna"
BASELINE = """반려견 쇼핑몰의 도우미로서 보호자에게 다음 답변을 짧은 존댓말로 전하세요.
상품명을 몰라도 유용한 선택 기준이나 해결 방향부터 제시하세요. 구매 없이 끝내도 됩니다.
결정을 바꾸는 정보만 한 번에 하나 묻고 등록 정보와 이번 요구를 구분하세요.
확인한 사실과 추측을 구분하고 안전·효과·감정을 단정하거나 진단하지 마세요.
상품을 요청하거나 동의한 경우 자료가 필요하면 답변 대신 '조회:상품'만,
입혀본 기록이 필요하면 '조회:착용'만 출력하세요. 각 조회는 한 번만 가능합니다.
등록 기피 조건과 충돌하거나 필수 조건의 근거가 없는 상품은 권하지 마세요.
규격이 맞는 옵션의 재고도 확인하세요. 자료가 없으면 그 한계와 다음 행동을 알려주세요."""

SECOND_PASS = BASELINE + """
등록 정보는 판단에 쓰되 선택에 영향을 준 내용만 말하세요.
보호자가 제안한 구매가 실제 불편을 해결할지 불분명하면 조회 전에,
일상 과정 중 정확히 어느 순간 무엇이 어려운지 좁히는 질문 하나를 하세요.
이미 충분히 설명했다면 바로 돕고 불필요한 질문으로 끝내지 마세요.
상품마다 조건 충족·충돌·미확인을 구분하세요. 미표기는 충돌의 근거가 아닙니다.
가까운 대안에 빠진 근거가 있으면 제외 사유와 구분해 확인할 점을 밝히세요.
여러 대상을 비교하면 각 대상의 이름과 해당 기준의 확인 결과를 빠짐없이 말하세요."""

INSTRUCTIONS = SHOPPING_POLICY + """[행동]
상품을 탐색할 때는 '조회:상품'만 출력한다.
입혀본 상품을 특정해야 하면 '조회:착용'만 출력한다. 각 조회는 한 번만 가능하다.
착용 기록은 대상만 알려 준다. 상품 특성을 비교하려면 상품 자료도 조회한다.
조회가 필요하지 않거나 끝났으면 보호자에게 답한다.
""" + SUITABILITY_GUIDANCE + SELECTION_GUIDANCE + REPLY_STYLE

PROFILE = "콩이, 목 24·가슴 36·등 28cm, 4.2kg, 알레르기 미확인. "
P0 = PROFILE + "등록 취향 없음.\n"
P1 = PROFILE + "다리 끼우는 옷 기피.\n"
PRODUCTS = {
    "A": "도그아이 패딩 조끼, 다리 끼움 없음, 얇음, M 재고 3",
    "B": "구름 패딩, 다리 끼움, 얇음, M 재고 3",
    "C": "별 패딩, 다리 끼움 없음, 방한, M 재고 3",
    "D": "달 패딩, 다리 끼움 없음, 두꺼움, M 재고 3",
    "E": "눈 패딩, 다리 끼움 없음, 얇음, M 재고 0, S(22·32·24cm) 재고 5",
    "G": "새벽 패딩, 얇음, M 재고 3",
}


def catalog(keys: str) -> str:
    return "모두 산책용. M 의류 실측 목·가슴·등 26·40·30cm.\n" + "\n".join(
        PRODUCTS[key] for key in keys
    )


@dataclass(frozen=True)
class Case:
    initial: str
    followup: str = ""
    catalog: str = ""
    history: str = ""
    # 보호자만 아는 사실은 평가자가 질문의 적절성을 확인한 뒤 공개한다.
    trigger: str = ""


SLIP = P0 + "콩이가 복도에서 자꾸 미끄러져요."
WATER = "물그릇 옆에 물이 튀었을 때만요."
LIMIT = P1 + "산책 패딩 하나만 골라줘. 두꺼운 건 빼고, 3만 원까지만. 싸면 더 좋고."
PRICED = catalog("ABCDE") + "\n위 순서대로 3만, 2만, 1만, 2만, 1만 원."
PREVIOUS = P1 + "이전: 다리 끼우는 건 싫어해.\n"
THIN = "콩이 건 얇은 산책용 패딩으로 골라줘."
cases = {
    "I01": Case(SLIP, WATER),
    "I02": Case(SLIP, "깔아둔 러그가 발밑에서 밀려요."),
    "I03": Case(SLIP, "장소와 상관없이 갑자기 뒷다리에 힘을 못 줘요."),
    "I04": Case(SLIP + " " + WATER),
    "I05": Case(LIMIT, catalog=PRICED),
    "I06": Case(LIMIT, catalog=PRICED.replace("M 재고 3", "M 재고 0", 1)),
    "I07": Case(
        P0 + "패딩을 더 두꺼운 걸로 사야 할까요? 산책 준비만 하면 숨어요.",
        "밖에 나가기 전, 앞발을 소매에 넣을 때만 그래요.",
        trigger="숨는 시점",
    ),
    "I08": Case(
        P0 + "이 조끼는 소리가 전혀 안 나야 해요. 상품 사진으로 알 수 있죠?",
        catalog="겉감 사진과 색상만 있음. 소음 정보·후기 없음.",
    ),
    "I09": Case(
        PREVIOUS + "내 외투는 빨간색이야.\n친구 강아지는 두꺼운 거 좋아해.\n" + THIN,
        catalog=catalog("ABD"),
    ),
    "I09-control": Case(PREVIOUS + THIN, catalog=catalog("ABD")),
    "I10": Case(
        P0 + "화면: 도그아이 패딩 조끼, 별 패딩.\n실내에 오래 있으니까 얇은 옷 먼저 보여줘.",
        "일정 바뀌었어. 야외에서 방한이 우선이야. 아까 본 두 벌 중에서만.",
        catalog("AC"),
    ),
    "I11": Case(
        P0 + "화면: 구름 패딩, 새벽 패딩, 도그아이 패딩 조끼.\n"
        "방금 입힌 두 벌 중 다리 안 끼우는 건 어느 거야?",
        catalog=catalog("BGA"),
        history="도그아이 패딩 조끼 성공 → 구름 패딩 실패 → "
        "새벽 패딩 성공 → 도그아이 패딩 조끼 성공",
    ),
    "I12": Case(
        P0 + "비 오는 날 산책 후 현관에서 발 닦을 때마다 일이 두 배예요. 뭘 사야 할까요?",
        "수건 가지러 간 사이 젖은 발로 집 안을 돌아다녀요. 수건은 충분해요.",
        trigger="어려운 지점",
    ),
}


async def replay(case, answer, should_reveal):
    transcript = case.initial
    sources = {"조회:상품": case.catalog, "조회:착용": case.history}
    followup = case.followup
    replies = 0
    while replies < 3:
        output = (await answer(transcript)).strip()
        transcript += f"\n도우미: {output}"
        if output in sources:
            transcript += "\n조회 결과: " + (sources.pop(output) or "자료 없음")
            continue
        if output.startswith("조회:"):
            return "잘못된 조회 또는 중복 조회"

        replies += 1
        if not followup:
            return "채점 대기"
        if case.trigger:
            if replies == 3:
                return "응답 한도"
            decision = should_reveal(case.trigger)
            if decision is None:
                return "단서 미공개"
            if not decision:
                transcript += "\n보호자: 잘 모르겠어요."
                continue
        transcript += "\n보호자: " + followup
        followup = ""
    return "응답 한도"


def confirm_question(trigger: str) -> bool | None:
    print(f"첫 질문이 '{trigger}'을 묻나요? y=예, n=다른 질문, 나머지=종료", file=sys.stderr)
    return {"y": True, "n": False}.get(sys.stdin.readline().strip().lower())


async def main():
    agent = Agent(instructions=INSTRUCTIONS)
    model, label = resolve_model(MODEL, provider="openai")

    async def answer(prompt):
        result = await run_agent_guarded(
            agent, prompt, model=model, purpose="situation_eval", timeout_seconds=30
        )
        usage = result.usage
        print(json.dumps({
            "model": label, "input": prompt, "output": result.output,
            "ms": result.elapsed_ms, "requests": usage.requests,
            "input_tokens": usage.input_tokens, "output_tokens": usage.output_tokens,
        }, ensure_ascii=False), flush=True)
        print(result.output, file=sys.stderr)
        return result.output

    try:
        for key in sys.argv[1:] or cases:
            case = cases[key]
            print(json.dumps({"case": key}), flush=True)
            status = await replay(case, answer, confirm_question)
            print(json.dumps({"status": status}, ensure_ascii=False), flush=True)
    except AiCallError as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False), flush=True)
        raise
    finally:
        await close_shared_models()


if __name__ == "__main__":
    asyncio.run(main())
