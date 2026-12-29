import type { DogProfile } from "@/entities/pet/types";
import type { CatalogProduct, ProductCategory, RecommendationEvaluationResult } from "./types";

// 옷 탭의 기본 진열 순서. 기존 패딩 A·B는 내 옷장과 조건 검색에서 유지한다.
const clothesDisplay = [
  "d489b7d8-5fcf-460a-9486-417548256161", "e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce", "88bc61b8-3e71-4d13-8ca3-655694bb7607",
  "39644be5-8709-4bcc-a28e-57fd3902bf53", "c9422494-27a5-49c8-b730-18c170ac1c99", "5047062e-0e8e-476c-be72-ea29012289c4",
];

/**
 * 첫 화면 "추천 상품"에 놓을 상품. 원래 첫 화면에 있던 showOnHome 상품을 앞에 그대로 두고, 나머지를 뒤에 더한다.
 * 알레르기 성분이 든 상품(isSafetyConflict)은 showOnHome이어도 넣지 않는다.
 * 더할 때 제외로 판정된 상품(이미 산 상품 등)은 개수를 채우려고 넣지 않는다.
 */
export function pickHomeProducts(evaluation: RecommendationEvaluationResult, defaultTab?: ProductCategory): CatalogProduct[] {
  const usable = [...evaluation.recommended, ...evaluation.needsCheck];
  const items = [
    ...[...usable, ...evaluation.excluded].filter(
      (item) => item.product.showOnHome && !item.isSafetyConflict,
    ),
    ...usable.filter((item) => !item.product.showOnHome),
  ].map((item) => item.product);
  if (defaultTab === "all") {
    return items.filter(item => item.category !== "clothes" || clothesDisplay.includes(item.productId));
  }
  if (defaultTab !== "clothes") return items;
  const byId = new Map(items.map(item => [item.productId, item]));
  return clothesDisplay.flatMap(id => byId.get(id) ?? []);
}

// 콩이 무대 아래에 놓을 옷. shortcut: 상품을 코드에 정해 둔다, 추천순으로 주는 API가 생기면 이 목록을 지운다.
const stageClothes = new Set([
  "5047062e-0e8e-476c-be72-ea29012289c4", // 넥워머패딩 카키
  "88bc61b8-3e71-4d13-8ca3-655694bb7607", // 트위드 하네스 조끼
  "c9422494-27a5-49c8-b730-18c170ac1c99", // 꽃무늬 코튼 누빔 조끼
  "e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce", // 겨울 올인원 후리스
  "9c9818a0-7221-4d4d-ae3a-21221d5ce66b", // 방한 패딩 B
  "bc749f0d-e842-43b0-8378-7ebb9247f453", // 방한 패딩 A
]);

/** 무대 아래에 놓을 옷만 받은 순서대로 고른다. 서버가 이 강아지에게 맞지 않아 뺀 옷은 채우지 않는다. */
export function pickStageClothes<T extends { productId: string }>(products: T[]): T[] {
  return products.filter(({ productId }) => stageClothes.has(productId));
}

/**
 * 좁은 칸에 넣을 짧은 이름. 앞에 붙은 [무료배송] 같은 말과 브랜드를 뺀다.
 * 예: "[무료배송] 도그아이 골지줄무늬티" → "골지줄무늬티"
 */
export function shortName(name: string, brand: string): string {
  const words = name.replace(/^(\s*\[[^\]]*\]+)+/, "").trim().split(/\s+/);
  return (words[0] === brand ? words.slice(1) : words).join(" ") || name;
}

const CATEGORY_OBJECT: Record<ProductCategory, string> = {
  all: "상품을",
  clothes: "옷을",
  harness: "하네스를",
  food: "사료를",
  snack: "간식을",
  gear: "용품을",
};

/** 고른 종류에 보여줄 상품이 없을 때의 문구. 예: "콩이에게 맞는 사료를 찾지 못했어요" */
export function emptyHomeText(pet: Pick<DogProfile, "name" | "allergyStatus"> | null, category: ProductCategory): string {
  if (pet?.allergyStatus === "unknown" && (category === "food" || category === "snack")) {
    return `${pet.name}의 알레르기 정보를 등록하면 안전한 ${CATEGORY_OBJECT[category]} 찾아드려요`;
  }
  return `${pet?.name ?? "아이"}에게 맞는 ${CATEGORY_OBJECT[category]} 찾지 못했어요`;
}
