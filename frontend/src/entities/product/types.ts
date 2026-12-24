export type ProductCategory = "all" | "clothes" | "harness" | "food" | "snack" | "gear";

export interface ReviewInfo {
  sampleCount: number;
  summary: string | null;
  sourceReviewIds: string[];
}

export interface CatalogProduct {
  productId: string;
  name: string;
  brand: string;
  category: Exclude<ProductCategory, "all">;
  price: number | null;
  sizeVerdict: "fit" | "ambiguous" | "unfit" | "unknown";
  recommendedSizeLabel: string | null;
  sizeReason: string;
  missingParts: string[];
  ingredients: string[];
  unknownIngredients: string[];
  tags: string[];
  alreadyPurchased: boolean;
  purchasedLabel?: string;
  review: ReviewInfo;
  imageUrl: string;
  imageFit: "cover" | "contain";
  actionLabel: "입혀보기" | "먹여보기" | "신겨보기" | "자세히 보기";
  showOnHome: boolean;
}
