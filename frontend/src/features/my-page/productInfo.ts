import { categories, products } from "@/entities/product/shopProducts";

type ShopProduct = (typeof products)[number];
export type Question = { title: string; blank: string; choices: string[] };

export function findProduct(productId: string): ShopProduct | undefined {
  return products.find((product) => product.productId === productId);
}

/** 상품 종류에 맞는 후기 질문. blank는 고르기 전에 보여 주는 빈칸 이름이다. */
export function questionsFor(product: ShopProduct): Question[] {
  if (product.category === categories.food || product.category === categories.snack) {
    return [
      { title: "잘 먹었나요?", blank: "먹은 정도", choices: ["잘 먹었어요", "조금 먹었어요", "안 먹었어요"] },
      { title: "먹은 뒤에는 어땠나요?", blank: "먹은 뒤", choices: ["괜찮았어요", "탈이 났어요", "잘 모르겠어요"] },
    ];
  }
  if (product.option === "사이즈") {
    return [
      { title: "사이즈가 어땠나요?", blank: "사이즈", choices: ["작았어요", "딱 맞았어요", "컸어요"] },
      { title: "입거나 찼을 때 어땠나요?", blank: "착용감", choices: ["편해했어요", "조금 어색해했어요", "싫어했어요"] },
    ];
  }
  return [
    { title: "써 보니 어땠나요?", blank: "만족도", choices: ["마음에 들어요", "보통이에요", "아쉬워요"] },
    { title: "아이가 편해했나요?", blank: "반응", choices: ["편해했어요", "조금 어색해했어요", "싫어했어요"] },
  ];
}
