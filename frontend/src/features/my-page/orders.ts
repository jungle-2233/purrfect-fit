import type { MyOrder } from "./types";

const STATUS_LABELS: Record<string, string> = { new: "주문 접수", preparing: "상품 준비 중", shipping: "배송 중", delivered: "배송 완료" };

/** 배송 상태를 화면 문구로 바꾼다. 모르는 상태는 그대로 보여 준다. */
export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/** 구매확정한 상품 하나만 배송 완료로 바꾼다. */
export function withReceived(orders: MyOrder[], itemId: string): MyOrder[] {
  return orders.map((order) => ({
    ...order,
    items: order.items.map((item) => (item.id === itemId ? { ...item, status: "delivered" } : item)),
  }));
}
