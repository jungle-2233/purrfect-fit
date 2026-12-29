import { tagLabels } from "@/entities/product/tags";
import { apiRequest } from "@/lib/apiClient";
import { localImages } from "./localImages";

export type ProductSummary = {
  productId: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  imageUrl: string;
  isSoldOut: boolean;
  reviewCount: number;
  ratingAverage: number | null; // 별점이 있는 후기만으로 낸 평균. 하나도 없으면 null
};

export type ProductOption = {
  optionId: string;
  sizeId: string | null;
  name: string;
  extraPrice: number;
  stock: number;
};

export type ProductSize = {
  sizeId: string;
  sizeLabel: string;
  neckMinCm: number | null;
  neckCm: number | null;
  chestMinCm: number | null;
  chestCm: number | null;
  backMinCm: number | null;
  backCm: number | null;
  sleeveCm: number | null;
  widthCm: number | null;
};

export type ProductDetail = ProductSummary & {
  sizes: ProductSize[];
  options: ProductOption[];
  ingredients: { rawName: string; ingredientCode: string | null }[];
  rawIngredients: string | null;
  rawMaterials: string | null;
  tags: string[];
  description: ({ type: "text"; text: string } | { type: "image"; imageUrl: string })[] | null;
  isStretchy: boolean | null;
  sizeMeasureType: "garment" | "body" | null;
};

type ProductPage = { items: ProductSummary[]; total: number; page: number; pageSize: number };
export type Sort = "latest" | "priceAsc" | "priceDesc";
const labels: Record<string, string> = {
  food: "사료", snack: "간식", health: "영양제·건강", clothes: "의류·패션",
  outdoor: "산책·외출", hygiene: "위생·배변·목욕", living: "리빙·식기", toy: "장난감·훈련",
};

export function categoryName(code: string) {
  return Object.hasOwn(labels, code) ? labels[code] : code;
}

export function productImage(item: Pick<ProductSummary, "productId" | "imageUrl">) {
  // 복제 상품은 원본의 로컬 이미지 경로를 공유해도 구매 ID는 그대로 쓴다.
  const source = /^\/?products\/([0-9a-f-]{36})\/main\.png$/.exec(item.imageUrl)?.[1];
  return localImages[item.productId] ?? (source && localImages[source]) ?? item.imageUrl;
}

const request = { cache: "no-store", skipRefresh: true } as const;

export function listProducts(q: string, category: string, sort: Sort, page: number) {
  const code = Object.keys(labels).find(key => labels[key] === category) ?? category;
  const params = new URLSearchParams({ q, category: code, sort, page: String(page) });
  return apiRequest<ProductPage>(`/api/products?${params}`, request);
}

export function getProduct(id: string, signal?: AbortSignal) {
  return apiRequest<ProductDetail>(`/api/products/${encodeURIComponent(id)}`, { ...request, signal });
}

// 상품 상세와 구매 화면은 같은 옵션 가격·재고를 사용한다.
export function purchaseProduct(data: ProductDetail) {
  const sized = data.sizes.length > 0 || data.options.some(o => o.sizeId) ||
    (["clothes", "outdoor"].includes(data.category) &&
      data.options.some(o => /^(?:X{0,3}[SL]|M)$/i.test(o.name.trim())));
  const available = data.options.filter(option => option.stock > 0);
  return {
    ...data,
    category: categoryName(data.category),
    imageUrl: productImage(data),
    imageFit: "contain",
    unitPrice: data.price,
    price: data.price.toLocaleString("ko-KR") + "원",
    soldOut: data.isSoldOut || !available.length,
    choices: data.options.map(option => option.name),
    selected: available[0]?.name ?? "",
    option: sized ? "사이즈" : "옵션",
    description: tagLabels(data.tags).join(" · "),
    summary: data.rawIngredients ?? "",
  };
}
export type PurchaseProduct = ReturnType<typeof purchaseProduct>;
