"use client";

import Link from "next/link";
import { useState } from "react";
import { LoginCard } from "@/components/LoginCard";
import { useConfirm } from "@/components/useConfirm";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMyOrders } from "../hooks/useMyOrders";
import type { OrderedItem } from "../types";
import { MyPageFrame } from "./MyPageFrame";
import { OrderCard } from "./OrderCard";
import { rowAction } from "./PurchaseRow";

export function OrderList() {
  const { state, loadMore, receive: receiveItem } = useMyOrders();
  const { confirm, dialog } = useConfirm();
  const dogState = useDogProfile();
  const hasDog = dogState.status === "ready" && dogState.dog !== null;
  const [message, setMessage] = useState("");
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  async function receive({ id }: OrderedItem) {
    if (!(await confirm("상품을 받으셨나요? 구매확정은 되돌릴 수 없어요.", "구매확정"))) return;
    try {
      await receiveItem(id);
      setMessage(hasDog ? "구매를 확정했어요. 이제 후기를 쓸 수 있어요." : "구매를 확정했어요. 아이 프로필을 등록하면 후기를 쓸 수 있어요.");
    } catch {
      setMessage("구매를 확정하지 못했어요. 다시 눌러 주세요.");
    }
  }

  async function showMore() {
    setIsLoadingMore(true);
    try {
      await loadMore();
      setMessage("");
    } catch {
      setMessage("주문을 더 불러오지 못했어요. 다시 눌러 주세요.");
    }
    setIsLoadingMore(false);
  }

  return (
    <MyPageFrame title="주문 · 배송">
      {state.status === "login" && <LoginCard next="/my-page/orders">로그인하면 주문한 상품과 배송 상태를 볼 수 있어요.</LoginCard>}
      {state.status === "loading" && <p role="status" className="py-16 text-center text-sm">주문 내역을 불러오는 중이에요.</p>}
      {state.status === "failed" && <p role="alert" className="py-16 text-center text-sm">주문 내역을 불러오지 못했어요. 새로고침해 주세요.</p>}
      {state.status === "ready" && !state.orders.length && (
        <section className="flex flex-col items-center gap-3 rounded-2xl border border-(--line) bg-white px-6 py-14 text-center">
          <h2 className="text-[22px] font-bold">아직 주문한 상품이 없어요</h2>
          <p className="text-sm text-(--sub)">상품을 주문하면 여기에서 볼 수 있어요.</p>
          <Link href="/shop" className="rounded-[14px] bg-(--brand) px-5 py-3 text-sm font-bold text-white">상품 둘러보기</Link>
        </section>
      )}
      {state.status === "ready" && state.orders.map((order) => <OrderCard key={order.orderId} order={order} onReceive={receive} />)}
      {/* 목록 아래쪽을 보다가 눌러도 결과가 보이게 화면 아래에 붙인다. */}
      <p role="status" className={message ? "sticky bottom-4 rounded-[10px] bg-(--notice) px-4 py-3 text-sm font-bold text-(--brand)" : "sr-only"}>{message}</p>
      {state.status === "ready" && state.hasMore && (
        <button type="button" disabled={isLoadingMore} onClick={showMore} className={`${rowAction} justify-self-center bg-white`}>
          {isLoadingMore ? "불러오는 중" : "더 보기"}
        </button>
      )}
      {dialog}
    </MyPageFrame>
  );
}
