"use client";

import { useSyncExternalStore } from "react";

// 입혀보기로 고른 상품 하나와 고른 색상·사이즈. 홈에서 누르고 내 옷장으로 오거나, 상품 상세를 다녀오거나, 새로고침해도 그대로 입고 있게 이 탭에 둔다.
const KEY = "purrfect-fit-worn-product";
const CHANGE = "purrfect-fit-worn-product-change";
const LINK_PARAM = "wear";

type WornProduct = {
  productId: string;
  /** 직접 고른 색상. 고르기 전에는 null */
  color: string | null;
  /** 직접 고른 사이즈. 고르기 전에는 null */
  sizeLabel: string | null;
};

let worn: WornProduct | null | undefined;

function readSaved(): WornProduct | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<WornProduct> | null;
    if (typeof saved?.productId !== "string") return null;
    return { productId: saved.productId, color: saved.color ?? null, sizeLabel: saved.sizeLabel ?? null };
  } catch {
    return null; // 저장소를 막아 둔 브라우저이거나 저장한 글이 깨졌다
  }
}

function readWorn(): WornProduct | null {
  if (worn === undefined) worn = readSaved();
  return worn;
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGE, notify);
  return () => window.removeEventListener(CHANGE, notify);
}

function save(next: WornProduct | null) {
  worn = next;
  try {
    if (next === null) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 저장하지 못하면 새로고침할 때 벗은 모습으로 시작한다
  }
  window.dispatchEvent(new Event(CHANGE));
}

/** 강아지에게 입힐 상품을 바꾼다. 색상과 사이즈를 정하지 않으면 새로 고른다. null이면 벗긴다. */
export function wearProduct(productId: string | null, { color, sizeLabel }: Pick<WornProduct, "color" | "sizeLabel"> = { color: null, sizeLabel: null }) {
  save(productId === null ? null : { productId, color, sizeLabel });
}

/** 입고 있는 상품의 색상이나 사이즈를 바꾼다. */
export function pickWornOption(option: Partial<Pick<WornProduct, "color" | "sizeLabel">>) {
  const now = readWorn();
  if (now) save({ ...now, ...option });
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

/** 입혀 보고 있는 상품과 직접 고른 색상, 사이즈. 바뀌기 전에는 늘 같은 객체를 준다. 없으면 null */
export function useWorn(): WornProduct | null {
  return useSyncExternalStore(subscribe, readWorn, () => null);
}

/** 입고 있는 상품에서 직접 고른 색상과 사이즈. 고르지 않은 것은 null */
export function readWornOption(): Pick<WornProduct, "color" | "sizeLabel"> {
  return readWorn() ?? { color: null, sizeLabel: null };
}

/** 입혀 보고 있는 상품의 UUID. 없으면 null */
export function useWornProduct(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => readWorn()?.productId ?? null,
    () => null,
  );
}
