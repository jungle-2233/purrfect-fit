import type { ClothItem } from "@/components/dog-3d/clothItem";
import type { ProductSizeVerdict } from "@/entities/product/sizeVerdict";
import { sizeOrDefault } from "../clothFit";
import type { ProductCloth } from "./api";

/** 사이즈 판정. 로그인 전이거나 판정을 받지 못했으면 null */
type Verdict = ProductSizeVerdict | null;

type Worn = {
  productId: string;
  clothes: ProductCloth[];
  color: string;
  /** 직접 고른 사이즈. 고르기 전(null)에는 판정을 따라간다. */
  chosenSize: string | null;
  verdict: Verdict;
};

/** 전에 이 상품에서 직접 고른 것. 고르지 않았으면 null */
type Picked = { color: string | null; sizeLabel: string | null };

type Next = {
  productId: string;
  picked: Picked;
  clothes: ProductCloth[] | null;
  /** 아직 답이 없으면 undefined */
  verdict: Verdict | undefined;
  /** 판정을 더 기다리지 않는다 */
  isLate: boolean;
};

export type TryOnState = {
  /** 고른 옷. 3D 옷과 사이즈가 정해지면 worn이 된다. */
  next: Next | null;
  /** 입고 있는 옷. 다른 옷을 골라도 그 옷을 입힐 수 있을 때까지 그대로 둔다. */
  worn: Worn | null;
};

export type TryOnAction =
  | { type: "start"; productId: string | null; picked?: Picked }
  | { type: "clothes"; productId: string; clothes: ProductCloth[] }
  | { type: "verdict"; productId: string; verdict: Verdict }
  | { type: "late"; productId: string }
  | { type: "color"; color: string }
  | { type: "size"; sizeLabel: string | null };

export const NOTHING_WORN: TryOnState = { next: null, worn: null };

function wearWhenReady({ next, worn }: TryOnState): TryOnState {
  if (!next?.clothes || (next.verdict === undefined && !next.isLate)) return { next, worn };
  const { productId, clothes, picked, verdict = null } = next;
  // 전에 고른 색상이나 사이즈가 지금은 없으면 처음 입힐 때처럼 고른다
  const cloth = clothes.find(({ color }) => color === picked.color) ?? clothes[0];
  const chosenSize = cloth.item.sizes.find(({ sizeLabel }) => sizeLabel === picked.sizeLabel)?.sizeLabel ?? null;
  return { next: null, worn: { productId, clothes, color: cloth.color, chosenSize, verdict } };
}

/** 앞에 고른 옷의 답이 늦게 와도 지금 옷에는 쓰지 않도록, 답마다 상품을 확인한다. */
export function tryOnReducer(state: TryOnState, action: TryOnAction): TryOnState {
  const { next, worn } = state;
  switch (action.type) {
    case "start": {
      const { productId, picked = { color: null, sizeLabel: null } } = action;
      if (productId === null) return NOTHING_WORN;
      return { next: { productId, picked, clothes: null, verdict: undefined, isLate: false }, worn };
    }
    case "clothes":
      return next?.productId === action.productId ? wearWhenReady({ next: { ...next, clothes: action.clothes }, worn }) : state;
    case "late":
      return next?.productId === action.productId ? wearWhenReady({ next: { ...next, isLate: true }, worn }) : state;
    case "verdict":
      if (next) {
        return next.productId === action.productId ? wearWhenReady({ next: { ...next, verdict: action.verdict }, worn }) : state;
      }
      return worn?.productId === action.productId ? { next, worn: { ...worn, verdict: action.verdict } } : state;
    case "color":
      return worn ? { next, worn: { ...worn, color: action.color } } : state;
    case "size":
      return worn ? { next, worn: { ...worn, chosenSize: action.sizeLabel } } : state;
  }
}

/** 처음 입힐 사이즈. 추천이 없으면 가장 가까운 것이나 맞는 것 중 처음 것이고, 판정이 없거나 3D 옷에 없는 사이즈면 M이다. */
export function firstSize(item: Pick<ClothItem, "sizes">, verdict: Verdict): string {
  const sizeId = verdict?.recommendedSizeId ?? verdict?.closestSizeId ?? verdict?.sizes.find((size) => size.verdict === "fit")?.sizeId;
  return sizeOrDefault(item, verdict?.sizes.find((size) => size.sizeId === sizeId)?.sizeLabel);
}

/** 지금 입힐 3D 옷과 사이즈. 입은 옷이 없으면 null */
export function wearingOf(worn: Worn | null): { cloth: ProductCloth; sizeLabel: string } | null {
  const cloth = worn?.clothes.find(({ color }) => color === worn.color);
  if (!worn || !cloth) return null;
  return { cloth, sizeLabel: worn.chosenSize ?? firstSize(cloth.item, worn.verdict) };
}
