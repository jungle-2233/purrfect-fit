import { apiRequest } from "@/lib/apiClient";
import type { ProductChoices, ProductInput, SizeReview, SizeStatus, SizeTable } from "./productTypes";

const PRODUCTS = "/api/seller/products";

export function fetchProductChoices(): Promise<ProductChoices> {
  return apiRequest(`${PRODUCTS}/choices`);
}

/** 상품을 등록한다. 같은 productId로 다시 보내면 한 번만 등록된다. */
export function createProduct(productId: string, input: ProductInput, cover: Blob, details: File[]): Promise<{ sizeStatus: SizeStatus | null }> {
  const body = new FormData();
  body.append("data", JSON.stringify({ productId, ...input }));
  body.append("cover", cover, "cover.jpg");
  for (const photo of details) body.append("details", photo);
  return apiRequest(PRODUCTS, { method: "POST", body });
}

export function startSelling(productId: string): Promise<void> {
  return apiRequest(`${PRODUCTS}/${productId}/sale-status`, { method: "PUT", body: { saleStatus: "on_sale" } });
}

export function fetchSizeReview(productId: string): Promise<SizeReview> {
  return apiRequest(`${PRODUCTS}/${encodeURIComponent(productId)}/sizes`, { cache: "no-store" });
}

/** 사이즈를 확인했다고 저장한다. 저장한 뒤에는 고칠 수 없다. */
export function approveSizes(productId: string, table: SizeTable): Promise<void> {
  return apiRequest(`${PRODUCTS}/${productId}/sizes`, { method: "PUT", body: table });
}
