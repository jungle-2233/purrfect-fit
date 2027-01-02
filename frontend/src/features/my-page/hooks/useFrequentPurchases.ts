"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import {
  getFrequentPurchases,
  getServerFrequentPurchases,
  loadFrequentPurchases,
  retryFrequentItem,
  subscribeFrequentPurchases,
  type FrequentItem,
} from "../frequentPurchaseCache";

export type { FrequentItem } from "../frequentPurchaseCache";

export function useFrequentPurchases() {
  const { session, restoring } = useMockSession();
  const userId = session?.userId ?? null;
  const entry = useSyncExternalStore(
    subscribeFrequentPurchases, getFrequentPurchases, getServerFrequentPurchases,
  );
  const loadedUserId = entry?.userId;
  useEffect(() => {
    if (userId) loadFrequentPurchases(userId);
  }, [userId, loadedUserId]);

  const state = !userId
    ? { status: restoring ? "loading" as const : "login" as const }
    : entry?.userId === userId ? entry.state : { status: "loading" as const };

  async function retry(item: FrequentItem) {
    if (userId) await retryFrequentItem(userId, item);
  }

  return { state, retry };
}
