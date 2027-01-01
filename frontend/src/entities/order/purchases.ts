import { apiRequest } from "@/lib/apiClient";

/** 내가 산 상품 하나. 약속은 docs/data-format/order.md의 "구매 기록 하나"에 있다. */
export type PurchasedItem = { orderItemId: string; productId: string; name: string; option: string; imageUrl: string };

/** 내가 산 상품을 최근 것부터 받는다. */
export const fetchPurchasedItems = () => apiRequest<PurchasedItem[]>("/api/orders/me", { cache: "no-store" });
