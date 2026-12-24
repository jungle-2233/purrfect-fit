import type { CartLine } from "@/entities/cart/types";

export interface Receipt {
  id: string;
  createdAt: string;
  items: (CartLine & { name: string; unitPrice: number; imageUrl?: string; imageFit?: string })[];
  subtotal: number;
  shipping: number;
  total: number;
}

export function readOrders(key: string, storage = localStorage): Receipt[] {
  const data: unknown = JSON.parse(storage.getItem(key) ?? "[]");
  if (!Array.isArray(data)) throw new Error("구매 기록을 읽지 못했어요.");
  return data;
}

type SavedOrder = { order: Receipt; rollback: () => void };

export function saveReceipt(key: string, order: Receipt, storage = localStorage): SavedOrder {
  const previous = storage.getItem(key);
  storage.setItem(key, JSON.stringify([order, ...readOrders(key, storage)]));
  return {
    order,
    rollback: () => {
      if (previous === null) storage.removeItem(key);
      else storage.setItem(key, previous);
    },
  };
}

export function submitOrder(
  direct: CartLine | undefined,
  saveDirectOrder: () => SavedOrder,
  checkoutCart: () => Receipt,
): Receipt {
  return direct ? saveDirectOrder().order : checkoutCart();
}
