import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { sizeOrDefault } from "@/components/dog-3d/firstSize";
import { fetchProductClothes } from "@/components/dog-3d/productClothes";

/** 들판에서 서로 알려 주는 입은 옷. 약속은 docs/data-format/walk.md에 있다. */
export type Worn = {
  productId: string;
  /** 색을 고르지 않는 상품이면 null */
  color: string | null;
  sizeLabel: string;
};

/** 알려 준 옷을 3D로 입힐 옷. 그런 상품이 없거나 3D 옷이 아직 없으면 null */
export async function outfitOf({ productId, color, sizeLabel }: Worn): Promise<DogOutfit | null> {
  const { clothes } = await fetchProductClothes(productId);
  const cloth = clothes.find((one) => one.color === color) ?? clothes[0];
  return cloth ? { item: cloth.item, sizeLabel: sizeOrDefault(cloth.item, sizeLabel), baseUrl: cloth.baseUrl } : null;
}
