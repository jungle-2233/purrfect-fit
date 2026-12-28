import { tagLabels } from "@/entities/product/tags";
import { snowpop, goatMilk } from "@/entities/product/agentSamples";
import { SAMPLE_CATALOG } from "@/entities/product/catalog";

export const categories = {
  clothes: "의류·패션",
  harness: "산책·외출",
  gear: "산책·외출",
  food: "사료",
  snack: "간식",
};

export const vestId = "310964d8-623b-406e-8e6c-61180748e307";
const sizes = ["S", "M", "L"];
// shortcut: 재고 데이터가 없어 화면 확인용으로 한 상품만 품절로 둔다. 재고 API가 생기면 이 줄을 지우고 API 값으로 바꾼다.
const EXAMPLE_SOLD_OUT = new Set(["49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf"]);
const weights: Record<string, string> = {
  "196f2992-c674-406e-88fe-27974e82c5f3": "1.3kg",
  "a0b5c680-d5bd-4dda-aabe-c6992958610e": "20g",
  "49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf": "45g",
  "674e4aaf-8f21-45b7-940a-fd16489f09a6": "70g",
};

// 스노우팝과 산양유는 상단에 전용 옵션과 설명으로 한 번만 진열한다.
const remainingProducts = SAMPLE_CATALOG.filter(
  item => item.productId !== snowpop.productId && item.productId !== goatMilk.productId,
);

export const products = [
  {
    productId: vestId, name: "하네스 겸용 패딩 조끼", brand: "이렇개딱맞냥",
    category: categories.clothes, unitPrice: 39000, tags: ["winter_wear", "winter", "walking"],
    imageUrl: "/catalog/vest.png", imageFit: "contain",
    option: "사이즈", choices: sizes, selected: "M",
    description: "방한복 · 앞지퍼 · 하네스 겸용",
    summary: "앞지퍼와 등 중앙 연결부가 있어 하네스 위에 입힐 수 있어요.",
  },
  {
    productId: snowpop.productId, name: snowpop.name.replaceAll("\n", " "), brand: snowpop.brand,
    category: categories[snowpop.category], unitPrice: snowpop.price, tags: snowpop.tags,
    imageUrl: snowpop.imageUrl, imageFit: snowpop.imageFit,
    option: "사이즈", choices: sizes, selected: "M",
    description: "방한복 · 겨울 · 패딩 · 의류",
    summary: "겨울 산책용 경량 패딩 예시 상품이에요.",
  },
  {
    productId: "a746bfb2-9bdb-4675-af52-ba24578683e7", name: "뽀시래기 동결건조 큐브 트릿", brand: "뽀시래기",
    category: categories.snack, unitPrice: 16490, tags: ["snack", "freeze_dried", "cube"],
    imageUrl: "/home/prod-pposiraegi.png", imageFit: "cover",
    option: "옵션", choices: ["단일 상품"], selected: "단일 상품",
    description: "간식 · 동결건조 · 큐브",
    summary: "동결건조 간식 예시 상품이에요.",
  },
  {
    productId: goatMilk.productId, name: goatMilk.name.replaceAll("\n", " "), brand: goatMilk.brand,
    category: categories[goatMilk.category], unitPrice: goatMilk.price, tags: goatMilk.tags,
    imageUrl: goatMilk.imageUrl, imageFit: goatMilk.imageFit,
    option: "용량", choices: ["15g×4p"], selected: "15g×4p",
    description: "간식 · 소포장 · 스틱",
    summary: "소포장 스틱 간식 예시 상품이에요.",
  },
  ...remainingProducts.map((item) => {
    const weight = weights[item.productId];
    const sized = item.category === "clothes" || item.category === "harness" || item.productId === "3267bcac-9b4f-43aa-82ce-c3ee471591be";
    return {
      productId: item.productId, name: item.name.replaceAll("\n", " "),
      brand: item.brand,
      category: item.productId === "3267bcac-9b4f-43aa-82ce-c3ee471591be" ? categories.clothes : categories[item.category],
      unitPrice: item.price,
      description: item.ingredients.length ? `주원료 · ${item.ingredients.join(", ")}` : tagLabels(item.tags).join(" · "),
      tags: item.tags,
      searchIngredients: item.ingredients,
      imageUrl: item.imageUrl, imageFit: item.imageFit,
      option: sized ? "사이즈" : weight ? "용량" : "옵션",
      choices: sized ? sizes : [weight ?? "단일 상품"],
      selected: sized ? item.recommendedSizeLabel ?? "S" : weight ?? "단일 상품",
      summary: item.review.summary,
    };
  }),
].map(product => ({
  ...product,
  soldOut: EXAMPLE_SOLD_OUT.has(product.productId),
  price: product.unitPrice === null ? "가격 확인 필요" : product.unitPrice.toLocaleString("ko-KR") + "원",
}));
