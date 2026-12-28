"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@/lib/apiClient";
import { getProduct, purchaseProduct, type PurchaseProduct } from "./api";

export async function fetchProducts(ids: string[], signal?: AbortSignal) {
  const items = await Promise.all([...new Set(ids)].map(async id => {
    try {
      return purchaseProduct(await getProduct(id, signal));
    } catch (error) {
      if (error instanceof ApiError && [404, 422].includes(error.status)) return null;
      throw error;
    }
  }));
  return items.filter(item => item !== null);
}

// 장바구니와 찜의 상품은 현재 목록 페이지와 무관하게 조회한다.
export function useProducts(ids: string[]) {
  const key = JSON.stringify([...new Set(ids)].sort());
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; attempt: number; products: PurchaseProduct[]; error?: string }>();
  useEffect(() => {
    if (key === "[]") return;
    const controller = new AbortController();
    fetchProducts(JSON.parse(key), controller.signal).then(products => {
      if (!controller.signal.aborted) setState({ key, attempt, products });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ key, attempt, products: [], error: "상품 정보를 불러오지 못했어요." });
    });
    return () => controller.abort();
  }, [key, attempt]);
  const current = state?.key === key && state.attempt === attempt ? state : undefined;
  // 삭제 후 남은 항목은 그대로 보여 주되, 새 응답이 올 때까지 주문은 막는다.
  const cached = state?.products.filter(p => ids.includes(p.productId)) ?? [];
  const refreshing = !current && ids.length > 0 && ids.every(id => cached.some(p => p.productId === id));
  return {
    products: current?.products ?? cached,
    ready: key === "[]" || !!current,
    refreshing,
    error: current?.error,
    retry: () => setAttempt(value => value + 1),
  };
}
