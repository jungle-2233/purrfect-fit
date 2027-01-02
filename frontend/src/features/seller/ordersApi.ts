import { apiRequest } from "@/lib/apiClient";
import type {
  DelayReason,
  SellerOrder,
  SellerOrderStatus,
  SellerOrdersResponse,
  ShipmentSelector,
  ShipSellerOrderPayload,
} from "./ordersTypes";

export function fetchSellerOrders(params?: {
  status?: SellerOrderStatus | "all";
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<SellerOrdersResponse> {
  const search = new URLSearchParams();
  if (params?.status && params.status !== "all") {
    search.set("status", params.status);
  }
  const trimmedQuery = params?.q?.trim();
  if (trimmedQuery) {
    search.set("q", trimmedQuery);
  }
  if (params?.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  if (params?.offset !== undefined) {
    search.set("offset", String(params.offset));
  }
  const query = search.toString();
  return apiRequest<SellerOrdersResponse>(`/api/seller/orders${query ? `?${query}` : ""}`, {
    cache: "no-store",
  });
}

export function confirmSellerOrder(orderId: string): Promise<SellerOrder> {
  return apiRequest<SellerOrder>(`/api/seller/orders/${encodeURIComponent(orderId)}/confirm`, {
    method: "POST",
  });
}

export function shipSellerOrder(
  orderId: string,
  payload: ShipSellerOrderPayload,
): Promise<SellerOrder> {
  return apiRequest<SellerOrder>(`/api/seller/orders/${encodeURIComponent(orderId)}/ship`, {
    method: "POST",
    body: payload,
  });
}

/** 발송이 늦어진다고 구매자에게 종 알림을 보낸다. */
export function notifySellerOrderDelay(orderId: string, shipDate: string, reason: DelayReason): Promise<SellerOrder> {
  return apiRequest<SellerOrder>(`/api/seller/orders/${encodeURIComponent(orderId)}/delay`, {
    method: "POST",
    body: { shipDate, reason },
  });
}

export function updateSellerOrderTracking(
  orderId: string,
  payload: ShipSellerOrderPayload & { shipment: ShipmentSelector },
): Promise<SellerOrder> {
  return apiRequest<SellerOrder>(`/api/seller/orders/${encodeURIComponent(orderId)}/tracking`, {
    method: "PATCH",
    body: payload,
  });
}

export function deliverSellerOrder(
  orderId: string,
  shipment: ShipmentSelector,
): Promise<SellerOrder> {
  return apiRequest<SellerOrder>(`/api/seller/orders/${encodeURIComponent(orderId)}/deliver`, {
    method: "POST",
    body: { shipment },
  });
}
