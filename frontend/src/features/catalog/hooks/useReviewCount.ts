"use client";

import { useEffect, useState } from "react";
import { listProducts } from "@/entities/product/api";

// 화면에 함께 떠 있는 카드 여러 장이 요청 하나를 함께 쓴다.
let counts: Promise<Map<string, number>> | null = null;
let cards = 0;

// shortcut: 홈 카드는 예시 상품 목록을 써서 서버의 후기 개수를 따로 받아 온다. 상품 목록 첫 페이지(20개)만 읽으므로,
// 상품이 그보다 많아지거나 홈이 서버 상품을 쓰게 되면 그 응답의 reviewCount로 바꾼다.
function loadCounts() {
  counts ??= listProducts("", "", "latest", 1)
    .then(({ items }) => new Map(items.map(({ productId, reviewCount }) => [productId, reviewCount])))
    .catch(() => {
      counts = null; // 다음 화면에서 다시 시도한다
      return new Map<string, number>();
    });
  return counts;
}

/** 서버에 있는 그 상품의 후기 개수. 아직 모르거나 목록에 없는 상품이면 null이다. */
export function useReviewCount(productId: string): number | null {
  const [found, setFound] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    let ignore = false;
    cards += 1;
    loadCounts().then((map) => {
      if (!ignore) setFound(map);
    });
    return () => {
      ignore = true;
      cards -= 1;
      // 카드가 모두 사라지면 읽어 둔 개수를 버린다. 후기를 쓰거나 지우고 돌아오면 새로 읽어 개수가 맞는다.
      if (cards === 0) counts = null;
    };
  }, []);
  return found?.get(productId) ?? null;
}
