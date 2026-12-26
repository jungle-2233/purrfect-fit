import { SAMPLE_CATALOG } from "@/entities/product/catalog";
import type { MockPetProfile } from "@/entities/pet/types";
import { selectProducts, vestId } from "./catalog";
import type { Product } from "./types";

export interface HomeBannerSlide {
  id: string;
  imageSrc: string;
  align: "center" | "left";
  theme: "light" | "dark";
  eyebrow: string;
  titleLines: string[];
  sub?: string;
  cta: string;
  href: string;
}

export const HOME_BANNERS: HomeBannerSlide[] = [
  {
    id: "winter-outerwear",
    imageSrc: "/home/banner-winter-outerwear.jpg",
    align: "center",
    theme: "light",
    eyebrow: "이렇개딱맞냥 시즌 기획전",
    titleLines: ["겨울 패딩 ·", "방한 조끼"],
    cta: "모아보기",
    href: "#popular",
  },
  {
    id: "snacks-holiday",
    imageSrc: "/home/banner-snacks-holiday.jpg",
    align: "left",
    theme: "dark",
    eyebrow: "사료 · 간식 특집",
    titleLines: ["처음이라면", "소포장부터"],
    sub: "부담 없이 시작하는 첫 급여 간식",
    cta: "보러가기",
    href: "#food-snack",
  },
  {
    id: "walk-gear",
    imageSrc: "/home/banner-walk-gear.jpg",
    align: "center",
    theme: "dark",
    eyebrow: "산책 · 외출",
    titleLines: ["가볍게 나서는", "겨울 산책"],
    sub: "H형 하네스 · 이동가방 · 눈길 신발",
    cta: "모아보기",
    href: "#popular",
  },
];

export interface HomeQuickCategory {
  label: string;
  href: string;
  imageSrc?: string;
  imageFit?: "cover" | "contain";
  highlight?: boolean;
  iconKind?: "profile";
}

export const HOME_QUICK_CATEGORIES: HomeQuickCategory[] = [
  { label: "맞춤추천", href: "#for-pet", imageSrc: "/figma-1223/kong-avatar.png", imageFit: "cover", highlight: true },
  { label: "내 옷장", href: "/pet-agent", imageSrc: "/catalog/vest.png", imageFit: "contain" },
  { label: "아이 프로필", href: "/dog-profile", iconKind: "profile" },
  { label: "사료", href: "/products?category=사료", imageSrc: "/figma-1223/prod-wisetail-food.png", imageFit: "contain" },
  { label: "소포장 간식", href: "/products?q=소포장", imageSrc: "/figma-1223/prod-thereal-salmon.png", imageFit: "contain" },
  { label: "겨울옷", href: "/products?q=방한", imageSrc: "/figma-1223/prod-dogi-mustang.png", imageFit: "cover" },
  { label: "하네스·산책", href: "/products?category=산책·외출", imageSrc: "/figma-1223/prod-petbeo-harness.png", imageFit: "cover" },
  { label: "이동가방", href: "/products/b287d559-7e8a-418d-b88e-e5cb69066b63", imageSrc: "/figma-1223/prod-gatigati-bag.png", imageFit: "cover" },
];

export type BestTabKey = "all" | "wear" | "food" | "walk";

export const HOME_BEST_TABS: Array<{ key: BestTabKey; label: string }> = [
  { key: "all", label: "전체" },
  { key: "wear", label: "의류·하네스" },
  { key: "food", label: "사료·간식" },
  { key: "walk", label: "산책·외출" },
];

export const HOME_FOOD_SNACK_IDS = [
  "196f2992-c674-406e-88fe-27974e82c5f3",
  "49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf",
  "a746bfb2-9bdb-4675-af52-ba24578683e7",
  "9a2c2ed3-1763-4c66-8560-1b4aca85c5db",
];

export const HOME_POPULAR_IDS = [
  "39644be5-8709-4bcc-a28e-57fd3902bf53",
  "88bc61b8-3e71-4d13-8ca3-655694bb7607",
  "e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce",
  "3267bcac-9b4f-43aa-82ce-c3ee471591be",
  "b287d559-7e8a-418d-b88e-e5cb69066b63",
  "c536a528-9a17-445b-8cd7-52ad51c749b4",
  vestId,
  "a0b5c680-d5bd-4dda-aabe-c6992958610e",
];

const EXTRA_UNIT_LABEL: Record<string, string> = {
  "d489b7d8-5fcf-460a-9486-417548256161": "S · M · L",
  "a746bfb2-9bdb-4675-af52-ba24578683e7": "동결건조",
  "9a2c2ed3-1763-4c66-8560-1b4aca85c5db": "4개입 스틱",
  "196f2992-c674-406e-88fe-27974e82c5f3": "100g당 2,069원",
  "a0b5c680-d5bd-4dda-aabe-c6992958610e": "소포장 · 20g",
  "49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf": "45g · 부드러움",
  "3267bcac-9b4f-43aa-82ce-c3ee471591be": "발 둘레 확인",
  "b287d559-7e8a-418d-b88e-e5cb69066b63": "단일 상품",
  [vestId]: "S · M · L",
};

const reviewCountById = new Map(
  SAMPLE_CATALOG.map((item) => [item.productId, item.review.sampleCount]),
);

export function getHomeProductMeta(product: Product): { unit: string; reviewCount: number | null } {
  const unit = EXTRA_UNIT_LABEL[product.productId]
    ?? (product.option === "사이즈" ? "S · M · L" : product.selected);
  const reviewCount = reviewCountById.get(product.productId) ?? null;
  return { unit, reviewCount };
}

export function getBestProducts(tab: BestTabKey): Product[] {
  const tabIds: Record<BestTabKey, string[]> = {
    all: ["39644be5-8709-4bcc-a28e-57fd3902bf53", "88bc61b8-3e71-4d13-8ca3-655694bb7607", "e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce", "c536a528-9a17-445b-8cd7-52ad51c749b4"],
    wear: ["39644be5-8709-4bcc-a28e-57fd3902bf53", "88bc61b8-3e71-4d13-8ca3-655694bb7607", "e1ed3c45-7dd7-4b17-a1a1-2be2ce9adfce", vestId],
    food: HOME_FOOD_SNACK_IDS,
    walk: ["3267bcac-9b4f-43aa-82ce-c3ee471591be", "b287d559-7e8a-418d-b88e-e5cb69066b63", "c536a528-9a17-445b-8cd7-52ad51c749b4", "88bc61b8-3e71-4d13-8ca3-655694bb7607"],
  };

  return selectProducts(tabIds[tab]).slice(0, 4);
}

export interface PersonalizedHomeItem {
  product: Product;
  reason: string;
  tone: "safe" | "neutral";
  action: "quick_buy" | "try_on" | "buy_detail";
}

// 콩이 프로필은 닭 알레르기 확정이므로 닭 포함 사료(와이즈테일)는 맞춤 추천에서 제외한다.
const PERSONALIZED_IDS = [
  "d489b7d8-5fcf-460a-9486-417548256161",
  "c536a528-9a17-445b-8cd7-52ad51c749b4",
  "a0b5c680-d5bd-4dda-aabe-c6992958610e",
  "49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf",
];

export function getPersonalizedHomeItems(activePet: MockPetProfile | null): PersonalizedHomeItem[] {
  // 선택된 반려동물이 없을 때 기본 프로필(콩이) 기준으로 오인되지 않도록 빈 배열을 반환한다.
  if (!activePet) {
    return [];
  }

  const products = selectProducts(PERSONALIZED_IDS);
  const isBori = activePet.petId === "pet-bori";

  return products.map((product): PersonalizedHomeItem => {
    if (product.productId === "d489b7d8-5fcf-460a-9486-417548256161") {
      return isBori
        ? { product, reason: "등 길이 입력 후 확인 권장", tone: "neutral", action: "quick_buy" }
        : { product, reason: "M 권장 · 가슴 3cm 여유 (예시)", tone: "safe", action: "quick_buy" };
    }

    if (product.productId === "c536a528-9a17-445b-8cd7-52ad51c749b4") {
      return isBori
        ? { product, reason: "가슴 42cm 조절 범위 안", tone: "safe", action: "quick_buy" }
        : { product, reason: "가슴 조절 범위 안 · H형", tone: "safe", action: "quick_buy" };
    }

    if (product.productId === "a0b5c680-d5bd-4dda-aabe-c6992958610e") {
      return isBori
        ? { product, reason: "소포장 첫 급여용", tone: "safe", action: "quick_buy" }
        : { product, reason: "연어 원료 · 닭 미포함", tone: "safe", action: "quick_buy" };
    }

    return isBori
      ? { product, reason: "부드러운 식감 · 훈련용", tone: "safe", action: "quick_buy" }
      : { product, reason: "연어 원료 · 닭 미포함", tone: "safe", action: "quick_buy" };
  });
}

export function getPetSubtitle(activePet: MockPetProfile | null): string {
  if (!activePet) {
    return "반려동물을 선택하면 치수와 원료 기준 추천을 보여드려요.";
  }

  const measureParts = [
    activePet.chestCm !== null ? `가슴 ${activePet.chestCm}cm` : null,
    activePet.backLengthCm !== null ? `등 ${activePet.backLengthCm}cm` : "등 길이 미입력",
  ].filter(Boolean);

  const allergyPart = activePet.confirmedAllergens.length > 0
    ? `${activePet.confirmedAllergens.join(", ")} 알레르기 기준`
    : "등록된 알레르기 없음";

  return `${measureParts.join(" · ")} · ${allergyPart}으로 골랐어요.`;
}
