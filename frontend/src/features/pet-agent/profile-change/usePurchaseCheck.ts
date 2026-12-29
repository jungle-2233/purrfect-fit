import { useEffect, useState } from "react";
import type { Talk } from "./changesApi";
import { checkPurchases, type PurchaseCheck } from "./purchaseCheck";

/** 처음 뜰 때와 다시 확인을 누를 때만 조회한다. */
export function usePurchaseCheck({ petId, sessionId }: Talk) {
  const [check, setCheck] = useState<PurchaseCheck | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void checkPurchases({ petId, sessionId }, request.signal).catch(() => "failed" as const).then((result) => {
      if (request.signal.aborted) return;
      setCheck(result);
      setIsBusy(false);
    });
    return () => request.abort();
  }, [petId, sessionId, attempt]);

  function retry() {
    setIsBusy(true);
    setAttempt(attempt + 1);
  }
  return { check, isBusy, retry };
}
