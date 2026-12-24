"use client";

import Link from "next/link";
import { useOrders } from "@/entities/order/useOrders";
import { MyPageMenu } from "./MyPageMenu";
import { OrderCard } from "./OrderCard";

function Orders() {
  const state = useOrders();

  if (state.status === "loading") return <p role="status">주문 내역을 불러오는 중이에요.</p>;
  if (state.status === "failed") {
    return <p role="alert">주문 내역을 불러오지 못했어요. 새로고침해 주세요.</p>;
  }
  if (!state.orders.length) {
    return (
      <section className="flex flex-col items-center gap-3 rounded-2xl border border-(--line) bg-white px-6 py-14 text-center">
        <h2 className="text-[22px] font-bold">아직 주문한 상품이 없어요</h2>
        <p className="text-sm text-(--sub)">상품을 주문하면 여기에서 볼 수 있어요.</p>
        <Link href="/products" className="rounded-[14px] bg-(--brand) px-5 py-3 text-sm font-bold text-white">
          상품 둘러보기
        </Link>
      </section>
    );
  }
  return (
    <ul className="grid gap-4">
      {/* shortcut: 주문 기록에 배송 상태가 없어 최근 주문만 배송 중으로 보여 준다. 배송 API가 생기면 실제 상태로 바꾸고 "예시" 표시를 지운다. */}
      {state.orders.map((order, index) => (
        <li key={order.id}>
          <OrderCard order={order} isDelivered={index > 0} />
        </li>
      ))}
    </ul>
  );
}

export function OrderList() {
  return (
    <>
      <h1 className="mb-6 text-[26px] leading-8 font-bold">주문 · 배송</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[240px_1fr]">
        <MyPageMenu />
        <div className="min-w-0">
          <Orders />
        </div>
      </div>
    </>
  );
}
