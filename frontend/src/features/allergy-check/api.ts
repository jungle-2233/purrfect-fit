import type { Snack } from "./types";

// shortcut: 상품 API가 없어 예시 상품만 돌려준다. API가 생기면 아래 두 함수만 바꾼다. 원료는 모두 예시다.
const SNACKS: Snack[] = [
  {
    id: "salmon",
    name: "더리얼 필렛 연어 20g",
    brand: "더리얼",
    price: 3900,
    volume: "20g",
    imageUrl: "/figma-1223/prod-thereal-salmon.png",
    rawIngredients: "연어 70%, 고구마 20%, 완두콩 8%, 로즈마리 추출물 2%",
  },
  {
    id: "sweet-potato",
    name: "고구마 말이 간식 (예시)",
    brand: "예시 브랜드",
    price: 9900,
    volume: "100g",
    imageUrl: null,
    rawIngredients: "고구마 55%, 치킨 35%, 타피오카 전분 8%, 식물성 글리세린 2%",
  },
  {
    id: "crispy",
    name: "바삭 한입 간식 (예시)",
    brand: "예시 브랜드",
    price: 8900,
    volume: "80g",
    imageUrl: null,
    rawIngredients: "감자 60%, 가금류 분말 30%, 완두콩 10%",
  },
  {
    id: "soft-stick",
    name: "부드러운 스틱 간식 (예시)",
    brand: "예시 브랜드",
    price: 7900,
    volume: "60g",
    imageUrl: null,
    rawIngredients: "상세페이지 참조",
  },
];

export async function fetchSnacks(): Promise<Snack[]> {
  return SNACKS;
}

export async function fetchSnack(id: string): Promise<Snack | null> {
  return SNACKS.find((snack) => snack.id === id) ?? null;
}
