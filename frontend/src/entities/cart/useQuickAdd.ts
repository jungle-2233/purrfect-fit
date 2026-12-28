"use client";

import { useEffect, useRef, useState } from "react";
import { getProduct, purchaseProduct } from "@/entities/product/api";
import { useMockSession } from "@/entities/session/useMockSession";
import { ApiError } from "@/lib/apiClient";
import { QuickOptionError, resolveQuickOption } from "./quickAdd";
import { useCart } from "./useCart";

export function useQuickAdd(productId: string, optionName: string) {
  const { session } = useMockSession();
  const { dispatch, ready, error } = useCart();
  const request = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => () => request.current?.abort(), [productId, optionName, session?.userId]);

  async function add() {
    if (!ready || request.current) return false;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setNotice("");
    try {
      const detail = await getProduct(productId, controller.signal);
      if (controller.signal.aborted) return false;
      const option = resolveQuickOption(detail, optionName);
      return dispatch({
        type: "add", productId, optionId: option.optionId, option: option.name,
      }, [purchaseProduct(detail)]);
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof ApiError && cause.status === 404) {
          setNotice("판매 중인 상품을 찾을 수 없어요.");
        } else if (cause instanceof QuickOptionError) {
          setNotice(cause.message);
        } else {
          setNotice("상품 정보를 불러오지 못했어요. 다시 시도해 주세요.");
        }
      }
      return false;
    } finally {
      request.current = null;
      setPending(false);
    }
  }

  return { add, ready: ready && !pending, pending, error: notice || error };
}
