import { SAMPLE_CATALOG } from "@/features/pet-agent/fixtures/catalog";

export const categories = {
  clothes: "의류·하네스",
  harness: "의류·하네스",
  gear: "산책·외출",
  food: "사료",
  snack: "간식",
};

export const vestId = "harness-padding-vest";
const sizes = ["S", "M", "L"];
const weights: Record<string, string> = {
  "prod-wisetail-food": "1.3kg",
  "prod-thereal-salmon": "20g",
  "prod-drnuto-salmon": "45g",
};

export const products = [
  {
    productId: vestId, name: "하네스 겸용 패딩 조끼", brand: "pawfit",
    category: categories.clothes, price: "39,000원", tags: ["방한복", "겨울", "산책"],
    imageUrl: "/catalog/vest.png", imageFit: "contain",
    option: "사이즈", choices: sizes, selected: "M",
    summary: "앞지퍼와 등 중앙 연결부가 있어 하네스 위에 입힐 수 있어요.",
  },
  ...SAMPLE_CATALOG.map((item) => {
    const weight = weights[item.productId];
    const sized = item.category === "clothes" || item.category === "harness" || item.productId === "prod-snow-shoes";
    return {
      productId: item.productId, name: item.name.replaceAll("\n", " "),
      brand: item.brand, category: categories[item.category],
      price: item.price === null ? "가격 확인 필요" : item.price.toLocaleString("ko-KR") + "원",
      tags: [...item.tags, ...item.ingredients],
      imageUrl: item.imageUrl, imageFit: item.imageFit,
      option: sized ? "사이즈" : weight ? "용량" : "옵션",
      choices: sized ? sizes : [weight ?? "단일 상품"],
      selected: sized ? item.recommendedSizeLabel ?? "S" : weight ?? "단일 상품",
      summary: item.review.summary,
    };
  }),
];

export const featured = [vestId, "prod-padding-b", "prod-petbeo-harness", "prod-thereal-salmon", "prod-wisetail-food"];
export const related = ["prod-padding-b", "prod-snow-shoes", "prod-thereal-salmon", "prod-wisetail-food"];

export function selectProducts(ids: string[]) {
  return ids.flatMap(id => products.filter(product => product.productId === id));
}

const normalize = (value: string) => value.toLowerCase().replace(/[\s·]/g, "");

export function searchProducts(query: string, category: string) {
  const terms = query.trim().split(/\s+/).map(normalize);
  return products.filter(({name, brand, category: group, tags}) => {
    const content = normalize([brand, name, group, ...tags].join(" "));
    return (!category || group === category) && terms.every(term => content.includes(term));
  });
}
