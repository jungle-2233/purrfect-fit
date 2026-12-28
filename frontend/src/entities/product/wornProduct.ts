"use client";

import { useSyncExternalStore } from "react";

// 입혀보기로 고른 상품 하나. 홈에서 누르고 내 옷장으로 오거나 상품 상세를 다녀와도 그대로 입고 있게 이 탭에 둔다.
const KEY = "purrfect-fit-worn-product";
const CHANGE = "purrfect-fit-worn-product-change";
const LINK_PARAM = "wear";

let worn: string | null | undefined;

function readWorn(): string | null {
  if (worn !== undefined) return worn;
  try {
    worn = sessionStorage.getItem(KEY);
  } catch {
    worn = null; // 저장소를 막아 둔 브라우저
  }
  return worn;
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGE, notify);
  return () => window.removeEventListener(CHANGE, notify);
}

/** 강아지에게 입힐 상품을 바꾼다. null이면 벗긴다. */
export function wearProduct(productId: string | null) {
  worn = productId;
  try {
    if (productId === null) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, productId);
  } catch {
    // 저장하지 못하면 새로고침할 때 벗은 모습으로 시작한다
  }
  window.dispatchEvent(new Event(CHANGE));
}

/** 다른 화면에서 /pet-agent?wear=<상품 번호> 링크로 들어왔으면 그 상품을 입힌다. 새로고침할 때 또 입지 않게 주소에서는 지운다. */
export function wearLinkedProduct() {
  const url = new URL(window.location.href);
  const productId = url.searchParams.get(LINK_PARAM);
  if (!productId) return;
  url.searchParams.delete(LINK_PARAM);
  window.history.replaceState(null, "", url);
  wearProduct(productId);
}

/** 입혀 보고 있는 상품의 UUID. 없으면 null */
export function useWornProduct(): string | null {
  return useSyncExternalStore(subscribe, readWorn, () => null);
}

/** 콩이가 이 상품을 입은 작은 그림. null이면 안 입은 모습. 첫 화면에 진열하는 옷에만 있다. */
export function wornPicture(productId: string | null): string {
  return `/worn-dog/${productId ?? "none"}.webp`;
}
