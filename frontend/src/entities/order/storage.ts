import type { CartLine } from "@/entities/cart/types";

export interface DeliveryAddress {
  recipient: string;
  phone: string;
  postalCode: string;
  address: string;
  detail: string;
}

export interface Checkout {
  delivery: DeliveryAddress;
  request: string;
  payment: string;
}

export interface Receipt {
  idempotencyKey?: string;
  checkout?: Checkout;
  id: string;
  orderCode: string; // 화면에 보여 주는 짧은 번호
  createdAt: string;
  items: (CartLine & { name: string; unitPrice: number; imageUrl?: string; imageFit?: string })[];
  subtotal: number;
  shipping: number;
  total: number;
}

export function orderKey(userId?: string) {
  return `pawfit-orders-v2:${userId ?? "guest"}`;
}

export function readOrders(key: string, storage = localStorage): Receipt[] {
  return parseOrders(storage.getItem(key));
}

export function parseOrders(raw: string | null): Receipt[] {
  const data: unknown = JSON.parse(raw ?? "[]");
  if (!Array.isArray(data)) throw new Error("구매 기록을 읽지 못했어요.");
  return data;
}

type SavedOrder = { order: Receipt; rollback: () => void };

export function saveReceipt(key: string, order: Receipt, storage = localStorage): SavedOrder {
  const previous = storage.getItem(key);
  storage.setItem(key, JSON.stringify([order, ...parseOrders(previous)]));
  return {
    order,
    rollback: () => {
      if (previous === null) storage.removeItem(key);
      else storage.setItem(key, previous);
    },
  };
}

export function submitOrder(
  direct: CartLine | CartLine[] | undefined,
  saveDirectOrder: () => SavedOrder,
  checkoutCart: () => Receipt,
): Receipt {
  return direct ? saveDirectOrder().order : checkoutCart();
}
