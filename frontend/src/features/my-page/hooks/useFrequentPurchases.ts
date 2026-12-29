import { useEffect, useState } from "react";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { getProduct } from "@/entities/product/api";
import { useMockSession } from "@/entities/session/useMockSession";
import { ApiError } from "@/lib/apiClient";
import { fetchMyOrders } from "../api";
import { currentPurchase, readFrequent } from "../frequent";
import { visibleState } from "../reviews";
import type { FrequentPurchase } from "../types";

async function loadItem(item: FrequentPurchase, signal: AbortSignal) {
  try {
    return currentPurchase(item, await getProduct(item.productId, signal));
  } catch (error) {
    signal.throwIfAborted();
    const missing = error instanceof ApiError && error.status === 404;
    return { ...item, brand: "", price: null, status: missing ? "missing" as const : "failed" as const };
  }
}

export type FrequentItem = Awaited<ReturnType<typeof loadItem>>;
type State = { status: "ready"; items: FrequentItem[] } | { status: "failed" | "login" };

async function load(signal: AbortSignal): Promise<State> {
  const purchases = await readFrequent(before => fetchMyOrders(before, signal), signal);
  const items: FrequentItem[] = [];
  // 상품 수가 많아도 한 번에 보내는 상세 요청 수를 제한한다.
  const batch = 5;
  for (let i = 0; i < purchases.length; i += batch) {
    signal.throwIfAborted();
    items.push(...await Promise.all(purchases.slice(i, i + batch).map(item => loadItem(item, signal))));
  }
  return { status: "ready", items };
}

export function useFrequentPurchases() {
  const userId = useMockSession().session?.userId ?? null;
  const dog = useDogProfile();
  const [loaded, setLoaded] = useState<{ userId: string; state: State; signal: AbortSignal } | null>(null);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    load(controller.signal).then(state => {
      if (!controller.signal.aborted) setLoaded({ userId, state, signal: controller.signal });
    }).catch(error => {
      if (controller.signal.aborted) return;
      const login = error instanceof ApiError && error.status === 401;
      setLoaded({ userId, state: { status: login ? "login" : "failed" }, signal: controller.signal });
    });
    return () => controller.abort();
  }, [userId]);
  async function retry(item: FrequentItem) {
    if (item.status !== "failed" || !loaded || loaded.userId !== userId) return;
    const { signal } = loaded;
    if (signal.aborted) return;
    try {
      const updated = await loadItem(item, signal);
      setLoaded(now => {
        if (now?.signal !== signal || signal.aborted || now.state.status !== "ready") return now;
        const items = now.state.items.map(row => row === item ? updated : row);
        return { ...now, state: { status: "ready", items } };
      });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }

  return { state: visibleState(userId, dog.status === "ready" && dog.needsLogin, loaded), retry };
}
