"use client";

import { useSyncExternalStore } from "react";
import { useMockSession } from "@/entities/session/useMockSession";
import { products } from "./shopProducts";

// shortcut: 찜 API가 없어 이 브라우저에만 저장한다. 찜한 날짜도 없다. API가 생기면 이 파일을 바꾼다.
const change = "pawfit-wishlist-change";
const wishKey = (userId: string | undefined, productId: string) => `pawfit-wish:${userId ?? "guest"}:${productId}`;

function subscribe(notify: () => void) {
  window.addEventListener(change, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(change, notify);
    window.removeEventListener("storage", notify);
  };
}

export function useWishlist(productId: string) {
  const { session } = useMockSession();
  const key = wishKey(session?.userId, productId);
  const liked = useSyncExternalStore(subscribe, () => localStorage.getItem(key) === "1", () => false);

  function toggle() {
    if (localStorage.getItem(key) === "1") localStorage.removeItem(key);
    else localStorage.setItem(key, "1");
    window.dispatchEvent(new Event(change));
  }

  return { liked, toggle };
}

/** 찜한 상품 목록. 아직 읽기 전이면 undefined다. */
export function useWishedProducts() {
  const { session } = useMockSession();
  // 배열은 매번 새로 만들어져 끝없이 다시 그려지므로 글자로 이어 붙여 비교한다.
  const ids = useSyncExternalStore(
    subscribe,
    () => products.map(({ productId }) => productId).filter((id) => localStorage.getItem(wishKey(session?.userId, id)) === "1").join(","),
    () => undefined,
  );
  return ids === undefined ? undefined : products.filter(({ productId }) => ids.split(",").includes(productId));
}
