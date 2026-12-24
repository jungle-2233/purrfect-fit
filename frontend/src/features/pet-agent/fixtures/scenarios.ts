import type { ScenarioDefinition } from "../types";

export const RECOMMENDATION_SCENARIOS: ScenarioDefinition[] = [
  {
    id: "home",
    label: "1-1 메인 (기본)",
    description: "Figma 1223 메인 화면(943:1166) 그대로 시작합니다.",
    initialConditions: [],
  },
  {
    id: "default",
    label: "1-2 추천 (혼합)",
    description: "추천 후보 · 확인 필요 · 제외 · 기구매가 함께 있는 추천 상태",
    initialConditions: [
      {
        id: "cond-init-situation",
        kind: "situation",
        priority: "preferred",
        label: "강원도 2박 3일",
        value: "방한",
      },
      {
        id: "cond-init-budget",
        kind: "budget",
        priority: "required",
        label: "예산 50,000원 이하",
        value: "50000",
      },
    ],
  },
  {
    id: "all_unknown",
    label: "전부 미확인",
    description: "원료 '상세참조' · 치수 누락으로 단정할 수 없는 상태",
    initialConditions: [
      {
        id: "cond-unknown-situation",
        kind: "situation",
        priority: "preferred",
        label: "여행 준비",
        value: "방한",
      },
    ],
  },
  {
    id: "zero_results",
    label: "결과 0건",
    description: "필수 조건이 좁아 0건인 상태 (억지 채우기 금지)",
    initialConditions: [
      {
        id: "cond-zero-budget",
        kind: "budget",
        priority: "required",
        label: "예산 1,000원 이하",
        value: "1000",
      },
    ],
  },
  {
    id: "low_review_sample",
    label: "후기 표본 부족",
    description: "후기 표본(< 3건) 부족으로 요약 생략 상태",
    initialConditions: [
      {
        id: "cond-low-situation",
        kind: "situation",
        priority: "preferred",
        label: "겨울 산책",
        value: "방한",
      },
    ],
  },
  {
    id: "ai_failure",
    label: "AI 실패 fallback",
    description: "AI 호출 실패 시 조건을 지어내지 않고 안내",
    initialConditions: [
      {
        id: "cond-fail-budget",
        kind: "budget",
        priority: "required",
        label: "예산 50,000원 이하",
        value: "50000",
      },
    ],
  },
];

export const HOME_QUICK_CHIPS = [
  { label: "눈길 여행 준비물", text: "이번 금요일부터 강원도 2박 3일 눈길 여행 가. 패딩이랑 간식 5만원 안으로 골라줘" },
  { label: "먹던 사료 품절", text: "먹던 사료가 품절인데 닭 없는 사료나 간식 찾아줘" },
  { label: "소포장 간식", text: "부드러운 소포장 간식 2만원 안으로 찾아줘" },
];

export const DEV_TEST_UTTERANCES = [
  "다리 끼우는 옷 싫어해",
  "연어 먹으면 긁어",
  "만약 예산을 1만원으로 줄이면 어떨까?",
  "추천해줘",
];
