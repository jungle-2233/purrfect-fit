import type { Product } from "./types";

// shortcut: 상품 API가 없어 예시 상품 하나만 돌려준다. API가 생기면 이 함수만 바꾼다.
export async function fetchProduct(): Promise<Product> {
  return {
    name: "도그아이 스웨이드 무스탕 패딩",
    brand: "도그아이",
    price: 16900,
    imageUrl: "/figma-1223/prod-dogi-mustang.png",
    sizes: [
      { name: "S", neckCm: 23, chestCm: 35, backCm: 28 },
      { name: "M", neckCm: 26, chestCm: 41, backCm: 31 },
      { name: "L", neckCm: 28, chestCm: 46, backCm: 34 },
    ],
  };
}
