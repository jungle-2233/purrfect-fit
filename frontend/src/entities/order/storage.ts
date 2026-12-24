import type { CartLine } from "@/entities/cart/types";

export interface Receipt {
  id: string;
  createdAt: string;
  items: (CartLine & { name: string; unitPrice: number; imageUrl?: string; imageFit?: string })[];
  subtotal: number;
  shipping: number;
  total: number;
}

export function orderKey(userId?: string) {
  return `pawfit-orders-v1:${userId ?? "guest"}`;
}

export function readOrders(key: string): Receipt[] {
  return parseOrders(localStorage.getItem(key));
}

export function parseOrders(raw: string | null): Receipt[] {
  const data: unknown = JSON.parse(raw ?? "[]");
  if (!Array.isArray(data)) throw new Error("구매 기록을 읽지 못했어요.");
  return data;
}
