"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import { orderKey, parseOrders, type Receipt } from "./storage";

type OrdersState = { status: "loading" } | { status: "failed" } | { status: "ready"; orders: Receipt[] };

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
}

function snapshot(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return ""; // 저장소가 막히면 "주문 없음"이 아니라 읽기 실패로 처리한다.
  }
}

export function useOrders(): OrdersState {
  const { session } = useMockSession();
  const key = orderKey(session?.userId);
  const raw = useSyncExternalStore(subscribe, () => snapshot(key), () => undefined);

  return useMemo(() => {
    if (raw === undefined) return { status: "loading" };
    try {
      return { status: "ready", orders: parseOrders(raw) };
    } catch {
      return { status: "failed" };
    }
  }, [raw]);
}
