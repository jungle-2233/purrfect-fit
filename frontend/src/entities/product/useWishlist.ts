"use client";

import { useSyncExternalStore } from "react";
import { useMockSession } from "@/entities/session/useMockSession";


// shortcut: 찜 API가 없어 이 브라우저에만 저장한다. 찜한 날짜도 없다. API가 생기면 이 파일을 바꾼다.
const change = "pawfit-wishlist-change";
const wishKey = (userId: string | undefined, productId: string) => `pawfit-wish-v2:${userId ?? "guest"}:${productId}`;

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

/** 현재 목록 페이지에 없거나 신규 등록된 상품도 저장된 UUID로 조회한다. */
export function useWishedIds() {
  const { session } = useMockSession();
  const prefix = wishKey(session?.userId, "");
  const ids = useSyncExternalStore(
    subscribe,
    () => Object.keys(localStorage)
      .filter(key => key.startsWith(prefix) && localStorage.getItem(key) === "1")
      .map(key => key.slice(prefix.length)).sort().join(","),
    () => undefined,
  );
  return ids === undefined ? undefined : ids.split(",").filter(Boolean);
}
