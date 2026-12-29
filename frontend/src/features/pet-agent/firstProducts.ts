import { productImage } from "@/entities/product/api";
import type { DogProfile } from "@/entities/pet/types";
import type { FirstProduct, HomeProduct, ProductCategory } from "./types";

type Tab = FirstProduct["tab"];

const FOOD: Tab[] = ["food", "snack"];
const ACTION: Record<Tab, HomeProduct["actionLabel"]> = {
  clothes: "입혀보기",
  harness: "입혀보기",
  food: "먹여보기",
  snack: "먹여보기",
  gear: "자세히 보기",
};

export function toHomeProduct(item: FirstProduct): HomeProduct {
  return {
    productId: item.productId,
    name: item.name,
    brand: item.brand,
    category: item.tab,
    price: item.price,
    imageUrl: productImage(item),
    imageFit: FOOD.includes(item.tab) ? "contain" : "cover",
    actionLabel: item.isShoes ? "신겨보기" : ACTION[item.tab],
    check: item.check,
    missingDogParts: item.missingDogParts,
  };
}

// "전체" 탭에 놓을 순서. 카드 두 줄에 옷 둘과 나머지 종류를 하나씩 놓고, 네 번 되풀이한다.
const TWO_ROWS: Tab[] = ["clothes", "harness", "food", "clothes", "snack", "gear"];
const REPEAT = 4;

/** 고른 탭에 보여 줄 상품. 종류마다 서버가 정한 순서를 지킨다. */
export function pickTab(products: HomeProduct[], tab: ProductCategory): HomeProduct[] {
  if (tab !== "all") return products.filter((product) => product.category === tab);
  const order = Array.from({ length: REPEAT }, () => TWO_ROWS).flat();
  return order.flatMap((category, index) => {
    const nth = order.slice(0, index).filter((earlier) => earlier === category).length;
    return products.filter((product) => product.category === category)[nth] ?? [];
  });
}

/** 강아지의 이 값들이 바뀌면 추천도 달라진다. */
export function dogKey({ petId, weightKg, neckCm, chestCm, backCm, allergyStatus, allergies, preferences }: DogProfile) {
  return JSON.stringify([petId, weightKg, neckCm, chestCm, backCm, allergyStatus, allergies, preferences]);
}
