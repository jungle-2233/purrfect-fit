import { useEffect, useState } from "react";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { firstSize } from "@/components/dog-3d/firstSize";
import { fetchProductClothes } from "@/components/dog-3d/productClothes";
import type { DogProfile } from "@/entities/pet/types";
import { askVerdict } from "@/entities/product/askVerdict";
import { readWornOption, useWornProduct } from "@/entities/product/wornProduct";
import { outfitOf, type Worn } from "../outfit";

export type MyOutfit = { worn: Worn; outfit: DogOutfit };

/** "입혀보기"로 입혀 둔 옷과 색상, 사이즈를 그대로 쓴다. 사이즈를 고르지 않았으면 그 화면처럼 판정을 따른다. */
async function findOutfit(dog: DogProfile, productId: string): Promise<MyOutfit | null> {
  const { color, sizeLabel } = readWornOption();
  const { clothes } = await fetchProductClothes(productId);
  const cloth = clothes.find((one) => one.color === color) ?? clothes[0];
  if (!cloth) return null;
  const hasSize = cloth.item.sizes.some((size) => size.sizeLabel === sizeLabel);
  const worn = { productId, color: cloth.color, sizeLabel: sizeLabel && hasSize ? sizeLabel : firstSize(cloth.item, await askVerdict(dog, productId)) };
  const outfit = await outfitOf(worn);
  return outfit && { worn, outfit };
}

/** 내 강아지가 입고 있는 옷. 안 입었거나, 아직 불러오는 중이거나, 못 불러왔으면 null */
export function useMyOutfit(dog: DogProfile): MyOutfit | null {
  const productId = useWornProduct();
  const [found, setFound] = useState<MyOutfit | null>(null);

  useEffect(() => {
    if (productId === null) return;
    let ignore = false;
    findOutfit(dog, productId).then(
      (next) => { if (!ignore) setFound(next); },
      (error: unknown) => console.error("입고 있던 옷을 불러오지 못했어요.", error),
    );
    return () => {
      ignore = true;
    };
  }, [dog, productId]);

  return found?.worn.productId === productId ? found : null;
}
