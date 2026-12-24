"use client";

import { useSyncExternalStore } from "react";
import { useMockSession } from "@/entities/session/useMockSession";

const change = "pawfit-wishlist-change";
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
  const key = `pawfit-wish:${session?.userId ?? "guest"}:${productId}`;
  const liked = useSyncExternalStore(subscribe, () => localStorage.getItem(key) === "1", () => false);

  function toggle() {
    if (localStorage.getItem(key) === "1") localStorage.removeItem(key);
    else localStorage.setItem(key, "1");
    window.dispatchEvent(new Event(change));
  }

  return { liked, toggle };
}
