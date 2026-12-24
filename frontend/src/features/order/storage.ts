import type { CartLine } from "@/entities/cart/types";

export interface Receipt {
  id: string;
  createdAt: string;
  items: (CartLine & { name: string; unitPrice: number; imageUrl?: string; imageFit?: string })[];
  subtotal: number;
  shipping: number;
  total: number;
}

export function readOrders(key: string): Receipt[] {
  const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(data)) throw new Error("구매 기록을 읽지 못했어요.");
  return data;
}
