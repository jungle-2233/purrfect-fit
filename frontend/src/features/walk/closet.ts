import type { ClothStatus } from "@/components/dog-3d/productClothes";
import type { PurchasedItem } from "@/entities/order/purchases";
import { localImages } from "@/entities/product/localImages";
import { plainName, splitSelection } from "@/entities/product/wornOption";

/** 샀던 옷 한 벌 */
export type BoughtCloth = {
  productId: string;
  name: string;
  imageUrl: string;
  /** 산 옵션의 이름 */
  option: string;
  /** 산 색. 색을 고르지 않는 상품이면 null */
  color: string | null;
  sizeLabel: string;
  /** 3D 옷을 아직 만드는 중이라 입힐 수 없다. */
  isMaking: boolean;
};

/** 산 상품에서 3D로 입힐 수 있는 것만 고른다. 같은 상품의 같은 옵션은 여러 번 샀어도 하나만 남긴다. statuses에 없거나 null인 상품은 확인하지 못한 것이라 뺀다. */
export function clothesToWear(items: readonly PurchasedItem[], statuses: ReadonlyMap<string, ClothStatus | null>): BoughtCloth[] {
  const found = new Map<string, BoughtCloth>();
  for (const { productId, name, imageUrl, option } of items) {
    const status = statuses.get(productId);
    const key = JSON.stringify([productId, option]);
    if (found.has(key) || (status !== "ready" && status !== "making")) continue;
    found.set(key, { productId, name, imageUrl: localImages[productId] ?? imageUrl, option, ...lookOf(option), isMaking: status === "making" });
  }
  return [...found.values()];
}

/** 옵션 이름에서 색과 사이즈를 읽는다. "블루 M"은 블루와 M, "S (1~4kg)"는 S */
function lookOf(option: string): Pick<BoughtCloth, "color" | "sizeLabel"> {
  const name = plainName(option);
  const { color, size } = splitSelection(name);
  return { color: color ?? null, sizeLabel: size ?? name.replace(/\s*\(.*\)$/, "") };
}
