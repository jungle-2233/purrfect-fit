"use client";

import { useEffect, useState } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useMockSession } from "@/entities/session/useMockSession";
import { ApiError } from "@/lib/apiClient";
import { fetchMyOrders, receivePurchase } from "../api";
import { withReceived } from "../orders";
import { visibleState } from "../reviews";
import type { OrdersState } from "../types";

async function read(): Promise<OrdersState> {
  try {
    return { status: "ready", ...(await fetchMyOrders()) };
  } catch (error) {
    return { status: error instanceof ApiError && error.status === 401 ? "login" : "failed" };
  }
}

/** 로그인한 사람의 주문. 최근 10건을 먼저 받고 loadMore로 이어서 받는다. */
export function useMyOrders() {
  const userId = useMockSession().session?.userId ?? null;
  // 로그아웃했는지는 강아지 정보가 이미 가려 준다. 로그인 확인 중이면 loading이다.
  const dog = useDogProfile();
  const isLoggedOut = dog.status === "ready" && dog.needsLogin;
  const [loaded, setLoaded] = useState<{ userId: string; state: OrdersState } | null>(null);

  useEffect(() => {
    // 로그인한 사람이 없으면 읽지 않는다. 로그아웃 요청이 끝나기 전에 읽으면 앞사람의 주문이 온다.
    if (userId === null) return;
    let ignore = false;
    read().then((state) => {
      if (!ignore) setLoaded({ userId, state });
    });
    return () => {
      ignore = true;
    };
  }, [userId]);

  const state = visibleState(userId, isLoggedOut, loaded);

  /** 기다리는 사이 계정이 바뀌었으면 아무것도 바꾸지 않는다. */
  function update(change: (ready: Extract<OrdersState, { status: "ready" }>) => OrdersState) {
    setLoaded((now) => (now?.userId === userId && now.state.status === "ready" ? { ...now, state: change(now.state) } : now));
  }

  async function loadMore() {
    if (state.status !== "ready") return;
    const next = await fetchMyOrders(state.orders.at(-1)?.orderId);
    update((ready) => ({ ...ready, orders: [...ready.orders, ...next.orders], hasMore: next.hasMore }));
  }

  async function receive(itemId: string) {
    await receivePurchase(itemId);
    // 다시 읽으면 "더 보기"로 펼친 주문이 접히므로 바뀐 상품만 고친다.
    update((ready) => ({ ...ready, orders: withReceived(ready.orders, itemId) }));
  }

  return { state, loadMore, receive };
}
