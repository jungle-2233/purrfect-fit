import type { DogOutfit } from "@/components/dog-3d/clothItem";
import type { CatalogProduct, ShoppingTurnResponse, WorkspaceView } from "../types";

/** 상품 하나의 색상마다 처음 입힐 옷 */
export type Ready = { productId: string; outfits: DogOutfit[] };

/** 지금 화면에서 입혀 볼 수 있는 상품들. 보이는 순서대로 */
export function tryOnIds(view: WorkspaceView, products: CatalogProduct[], answer?: ShoppingTurnResponse): string[] {
  const { recommended = [], needsCheck = [] } = answer?.result ?? {};
  const seen = view === "results"
    ? [...recommended, ...needsCheck].filter(({ category }) => category === "clothes")
    : products.filter(({ actionLabel }) => actionLabel === "입혀보기");
  return seen.map(({ productId }) => productId);
}

/** 입고 있는 상품은 색상을 모두, 다른 상품은 누르면 처음 입힐 색상만 고른다. */
export function outfitsInOrder(ready: Ready[], wornProductId: string | null): DogOutfit[] {
  const isWorn = ({ productId }: Ready) => productId === wornProductId;
  return [
    ...ready.filter(isWorn).flatMap(({ outfits }) => outfits),
    ...ready.filter((one) => !isWorn(one)).flatMap(({ outfits }) => outfits.slice(0, 1)),
  ];
}

const MOST_EARLY = { touch: 2, desk: 6 }; // 다른 화면에서 미리 만들 상품 수

/**
 * 다른 화면을 보는 동안 미리 만들 상품들.
 * @param seen 곧 입혀볼 것 같은 순서대로. 입혀보기를 누른 상품, 보고 있는 상품, 내 옷장을 열면 처음 보일 상품. 없으면 null
 */
export function earlyIds(seen: (string | null)[], isTouch: boolean): string[] {
  const ids = seen.filter((id) => id !== null);
  return [...new Set(ids)].slice(0, isTouch ? MOST_EARLY.touch : MOST_EARLY.desk);
}
