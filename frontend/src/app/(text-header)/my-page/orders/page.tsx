import type { Metadata } from "next";
import { OrderList } from "@/features/my-page/components/OrderList";

export const metadata: Metadata = { title: "주문 · 배송 | 이렇개딱맞냥" };

export default function OrdersPage() {
  return <OrderList />;
}
