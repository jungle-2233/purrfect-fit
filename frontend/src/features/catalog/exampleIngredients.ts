import { chickenTreat } from "@/entities/product/agentSamples";

// shortcut: 상품 원료 API가 없어 화면 확인용으로 지어낸 예시 원료다. 실제 포장지와 다르다.
// 백엔드에 상품 원료가 생기면 이 파일을 지우고 API 값으로 바꾼다. 이 값을 보여 주는 화면에는 꼭 "예시"라고 표시한다.
export const EXAMPLE_INGREDIENTS: Record<string, string> = {
  "prod-wisetail-food": "닭고기 45%, 고구마 25%, 완두콩 20%, 당근 10%",
  "prod-drnuto-salmon": "연어 90%, 고구마 10%",
  [chickenTreat.productId]: [...chickenTreat.ingredients, "기타 원료 미기재"].join(", "),
  "prod-thereal-salmon": "연어 70%, 고구마 20%, 완두콩 8%, 로즈마리 추출물 2%",
  "prod-pposiraegi-cube": "오리고기 60%, 동물성 단백질 30%, 당근 10%",
  "prod-jogong-goatmilk": "산양유 50%, 타피오카 전분 40%, 식물성 글리세린 10%",
};
