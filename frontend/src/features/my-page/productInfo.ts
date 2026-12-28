import { products } from "@/entities/product/shopProducts";
import { CHOICES } from "@/entities/review/answers";

type ShopProduct = (typeof products)[number];
export type Question = { name: string; title: string; blank: string; choices: { code: string; label: string }[] };

export function findProduct(productId: string): ShopProduct | undefined {
  return products.find((product) => product.productId === productId);
}

const TEXTS: Record<string, { title: string; blank: string }> = {
  size: { title: "사이즈가 어땠나요?", blank: "사이즈" },
  comfort: { title: "입거나 찼을 때 어땠나요?", blank: "착용감" },
  appetite: { title: "잘 먹었나요?", blank: "먹은 정도" },
  after_eating: { title: "먹은 뒤에는 어땠나요?", blank: "먹은 뒤" },
  kibble_size: { title: "알갱이 크기는 어땠나요?", blank: "알갱이 크기" },
  satisfaction: { title: "써 보니 어땠나요?", blank: "만족도" },
};

/** 서버가 알려 준 속성 이름으로 만든 후기 질문. blank는 고르기 전에 보여 주는 빈칸 이름이다. */
export function questionsFor(names: string[]): Question[] {
  // 화면이 모르는 질문이 하나라도 있으면 답을 다 채울 수 없어 서버가 거절한다. 그때는 묻지 않는다.
  if (!names.every((name) => name in TEXTS)) return [];
  return names.map((name) => ({
    name,
    // 사이즈가 없는 상품은 입는 것이 아니라서 다르게 묻는다.
    ...(name === "comfort" && !names.includes("size") ? { title: "아이가 편해했나요?", blank: "반응" } : TEXTS[name]),
    choices: CHOICES[name],
  }));
}
