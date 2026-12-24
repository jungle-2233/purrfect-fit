import { products, vestId } from "@/entities/product/shopProducts";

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
    productId: vestId, name: "하네스 겸용 패딩 조끼", brand: "이렇개딱맞냥",
    category: categories.clothes, price: "39,000원", tags: ["방한복", "겨울", "산책"],
    imageUrl: "/catalog/vest.png", imageFit: "contain",
    option: "사이즈", choices: sizes, selected: "M",
    summary: "앞지퍼와 등 중앙 연결부가 있어 하네스 위에 입힐 수 있어요.",
  },
  {
    productId: "prod-baileypet-snowpop", name: "베일리펫 스노우팝 코튼블루", brand: "베일리펫",
    category: categories.clothes, price: "32,900원", tags: ["방한복", "겨울", "패딩", "의류"],
    imageUrl: "/home/prod-baileypet.png", imageFit: "cover",
    option: "사이즈", choices: sizes, selected: "M",
    summary: "겨울 산책용 경량 패딩 예시 상품이에요.",
  },
  {
    productId: "prod-pposiraegi-cube", name: "뽀시래기 동결건조 큐브 트릿", brand: "뽀시래기",
    category: categories.snack, price: "16,490원", tags: ["간식", "동결건조", "큐브"],
    imageUrl: "/home/prod-pposiraegi.png", imageFit: "cover",
    option: "옵션", choices: ["단일 상품"], selected: "단일 상품",
    summary: "동결건조 간식 예시 상품이에요.",
  },
  {
    productId: "prod-jogong-goatmilk", name: "조공 산양유 좋아해 15g×4p", brand: "조공",
    category: categories.snack, price: "5,000원", tags: ["간식", "소포장", "스틱"],
    imageUrl: "/home/prod-jogong.png", imageFit: "cover",
    option: "용량", choices: ["15g×4p"], selected: "15g×4p",
    summary: "소포장 스틱 간식 예시 상품이에요.",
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
