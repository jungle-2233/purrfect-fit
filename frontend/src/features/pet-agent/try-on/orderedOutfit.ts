import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { sizeOrDefault } from "@/components/dog-3d/firstSize";
import type { ProductCloth } from "@/components/dog-3d/productClothes";
import { splitSelection } from "@/entities/product/wornOption";

/** 주문한 옵션("오렌지 M", "M")의 색상과 사이즈로 입힐 옷. 주문한 색상의 3D 옷이 없으면 null */
export function orderedOutfit(clothes: ProductCloth[], option: string): DogOutfit | null {
  const { color, size = option } = splitSelection(option);
  const cloth = color ? clothes.find((c) => c.color === color) : clothes[0];
  return cloth ? { item: cloth.item, sizeLabel: sizeOrDefault(cloth.item, size), baseUrl: cloth.baseUrl } : null;
}
