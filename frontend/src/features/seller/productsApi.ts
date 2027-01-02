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

export function changeSaleStatus(productId: string, saleStatus: "on_sale" | "sold_out"): Promise<void> {
  return apiRequest(`${PRODUCTS}/${productId}/sale-status`, { method: "PUT", body: { saleStatus } });
}

/** seenStock은 화면에서 본 재고. 그사이 바뀌었으면 저장하지 않고 409가 온다. */
export function saveStock(productId: string, optionId: string, stock: number, seenStock: number): Promise<void> {
  return apiRequest(`${PRODUCTS}/${productId}/options/${optionId}/stock`, { method: "PUT", body: { stock, seenStock } });
}

export function fetchSizeReview(productId: string): Promise<SizeReview> {
  return apiRequest(`${PRODUCTS}/${encodeURIComponent(productId)}/sizes`, { cache: "no-store" });
}

/** 사이즈를 확인했다고 저장한다. 저장한 뒤에는 고칠 수 없다. */
export function approveSizes(productId: string, table: SizeTable): Promise<void> {
  return apiRequest(`${PRODUCTS}/${productId}/sizes`, { method: "PUT", body: table });
}
