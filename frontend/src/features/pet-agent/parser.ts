import type { ActiveCondition, ParsedUtteranceResult } from "./types";

function extractBudget(text: string): ActiveCondition | null {
  const match = text.match(/(\d+(?:\.\d+)?)\s*만\s*원/);
  if (match) {
    const won = Math.round(Number(match[1]) * 10000);
    return {
      id: `cond-budget-${won}`,
      kind: "budget",
      priority: "required",
      label: `예산 ${won.toLocaleString("ko-KR")}원 이하`,
      value: String(won),
      sourceQuote: match[0],
    };
  }

  const wonMatch = text.match(/(\d{4,6})\s*원/);
  if (wonMatch) {
    const won = Number(wonMatch[1]);
    return {
      id: `cond-budget-${won}`,
      kind: "budget",
      priority: "required",
      label: `예산 ${won.toLocaleString("ko-KR")}원 이하`,
      value: String(won),
      sourceQuote: wonMatch[0],
    };
  }

  return null;
}

function isQuestionOrHypothetical(text: string): boolean {
  const markers = ["?", "만약", "어떨까", "어때", "궁금", "혹시", "알려줘", "괜찮을까"];
  return markers.some((marker) => text.includes(marker));
}

function isMissingInfo(text: string): boolean {
  const compact = text.replace(/\s+/g, "");
  return (
    compact.length < 5 ||
    ["추천해줘", "뭐살까", "골라줘", "찾아줘"].includes(compact)
  );
}

// Mock 발화 파서 (#2-1 탐색용). 실제 LLM 연동 시 sourceQuote 부분 문자열 검증을 서버에서 수행.
export function parseUserUtteranceMock(
  rawInput: string,
  simulateAiFailure: boolean,
): ParsedUtteranceResult {
  const text = rawInput.trim();

  if (simulateAiFailure) {
    return {
      intent: "ai_failure",
      replyMessage:
        "요청을 분석하는 AI 호출에 실패했습니다. 조건을 임의로 바꾸지 않았으며, 아래 조건 칩을 직접 조정하거나 다시 시도해 주세요.",
      extractedConditions: [],
      proposedChanges: [],
    };
  }

  if (!text || isMissingInfo(text)) {
    return {
      intent: "missing_info",
      replyMessage: "어떤 용품과 조건을 찾는지 조금만 더 알려 주세요.",
      extractedConditions: [],
      proposedChanges: [],
      followUpQuestion: "찾는 종류(옷/간식/하네스), 예산, 피할 성분이 있나요?",
    };
  }

  if (isQuestionOrHypothetical(text)) {
    return {
      intent: "question_or_hypothetical",
      replyMessage:
        "가정·질문으로 이해했습니다. 실제 활성 조건과 프로필은 변경하지 않았습니다.",
      extractedConditions: [],
      proposedChanges: [],
    };
  }

  const extractedConditions: ActiveCondition[] = [];
  const proposedChanges: ParsedUtteranceResult["proposedChanges"] = [];

  const budget = extractBudget(text);
  if (budget) {
    extractedConditions.push(budget);
  }

  if (text.includes("강원도") || text.includes("여행") || text.includes("눈길")) {
    const label = text.includes("강원도") ? "상황: 강원도 여행" : "상황: 눈길·여행";
    extractedConditions.push({
      id: "cond-situation-trip",
      kind: "situation",
      priority: "preferred",
      label,
      value: "방한",
      sourceQuote: text.includes("강원도") ? "강원도" : text.includes("눈길") ? "눈길" : "여행",
    });
  }

  if (text.includes("간식") || text.includes("트릿")) {
    extractedConditions.push({
      id: "cond-cat-snack",
      kind: "category",
      priority: "preferred",
      label: "종류: 간식",
      value: "snack",
      sourceQuote: text.includes("간식") ? "간식" : "트릿",
    });
  } else if (text.includes("패딩") || text.includes("옷")) {
    extractedConditions.push({
      id: "cond-cat-clothes",
      kind: "category",
      priority: "preferred",
      label: "종류: 옷",
      value: "clothes",
      sourceQuote: text.includes("패딩") ? "패딩" : "옷",
    });
  }

  if (text.includes("다리") && (text.includes("싫") || text.includes("빼"))) {
    extractedConditions.push({
      id: "cond-dislike-leg-holes",
      kind: "dislike_fit",
      priority: "preferred",
      label: "제외 선호: 다리 끼움",
      value: "다리 끼움",
      sourceQuote: "다리",
    });
    proposedChanges.push({
      risk: "preference",
      kind: "dislike_fit",
      label: "다리 끼우는 옷 피하기",
      value: "다리 끼움",
      sourceQuote: text,
    });
  }

  if (text.includes("부드")) {
    extractedConditions.push({
      id: "cond-like-soft",
      kind: "like_trait",
      priority: "preferred",
      label: "선호: 부드러운 식감",
      value: "부드러운 식감",
      sourceQuote: "부드",
    });
    proposedChanges.push({
      risk: "preference",
      kind: "like_trait",
      label: "부드러운 식감 선호",
      value: "부드러운 식감",
      sourceQuote: text,
    });
  }

  const allergens: Array<{ keyword: string; canonical: string }> = [
    { keyword: "닭", canonical: "닭" },
    { keyword: "오리", canonical: "오리" },
    { keyword: "연어", canonical: "연어" },
  ];
  for (const allergen of allergens) {
    if (
      text.includes(allergen.keyword) &&
      (text.includes("알레르기") ||
        text.includes("긁") ||
        text.includes("피하") ||
        text.includes("빼"))
    ) {
      proposedChanges.push({
        risk: "safety",
        kind: "exclude_ingredient",
        label: `알레르기 의심: ${allergen.canonical} 제외`,
        value: allergen.canonical,
        sourceQuote: text,
      });
    }
  }

  if (extractedConditions.length === 0 && proposedChanges.length === 0) {
    return {
      intent: "missing_info",
      replyMessage:
        "말씀하신 내용에서 바로 적용할 조건을 확정하지 못했습니다. 없는 조건은 지어내지 않았습니다.",
      extractedConditions: [],
      proposedChanges: [],
      followUpQuestion: "예: '간식 2만원 안으로', '다리 끼우는 옷 싫어해', '오리 먹으면 긁어'",
    };
  }

  const hasSafety = proposedChanges.some((change) => change.risk === "safety");
  const isModify = proposedChanges.length > 0 && !text.includes("찾아");
  return {
    intent: isModify ? "modify_condition" : "search",
    replyMessage: hasSafety
      ? "안전 관련 조건(알레르기 등)은 보호자 확인 전까지 프로필에 저장하지 않습니다. 아래 확인 바에서 승인 여부를 선택해 주세요."
      : "입력한 말에서 확인된 조건만 반영 후보로 정리했습니다.",
    extractedConditions,
    proposedChanges,
  };
}
