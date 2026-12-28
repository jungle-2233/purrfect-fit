"use client";

import { useEffect, useState } from "react";
import { fetchProductReviews } from "../api";
import type { ProductReviews } from "../types";

type State = { status: "loading" | "failed" } | ({ status: "ready" } & ProductReviews);

/** 상품의 후기. 로그인하지 않아도 볼 수 있다. */
export function useProductReviews(productId: string): State {
  const [loaded, setLoaded] = useState<{ productId: string; state: State } | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchProductReviews(productId)
      .then((data): State => ({ status: "ready", ...data }))
      .catch((): State => ({ status: "failed" }))
      .then((state) => {
        if (!ignore) setLoaded({ productId, state });
      });
    return () => {
      ignore = true;
    };
  }, [productId]);

  return loaded?.productId === productId ? loaded.state : { status: "loading" };
}
