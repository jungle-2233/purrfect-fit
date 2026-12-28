import { useEffect, useMemo, useState } from "react";
import type { DogSize } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { useWornProduct, wearLinkedProduct, wearProduct } from "@/entities/product/wornProduct";
import { startSize } from "../clothFit";
import { fetchProductClothes, type ProductCloth } from "./api";

const NOT_MADE = "이 옷은 아직 3D로 준비되지 않았어요";
const MAKING = "이 옷을 3D로 만드는 중이에요. 잠시 뒤에 다시 눌러 주세요";
const LOAD_FAILED = "옷을 불러오지 못했어요. 다시 눌러 주세요";
const WEAR_FAILED = "옷을 입히지 못했어요. 다시 눌러 주세요";

type Loaded = {
  productId: string;
  clothes: ProductCloth[];
  color: string;
  /** 직접 고른 사이즈. 고르기 전(null)에는 강아지 치수에 가까운 사이즈를 따라간다. */
  sizeLabel: string | null;
};

/** 입혀보기로 고른 상품의 3D 옷과 지금 고른 색상·사이즈. dogSize를 아직 모르면 null */
export function useTryOn(dogSize: DogSize | null) {
  const productId = useWornProduct();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [shown, setShown] = useState<DogOutfit | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(wearLinkedProduct, []);

  useEffect(() => {
    if (productId === null) return;
    let ignore = false;
    const giveUp = (reason: string) => {
      if (ignore) return;
      setFailure(reason);
      wearProduct(null);
    };
    fetchProductClothes(productId)
      .then(({ clothes, isMaking }) => {
        if (!clothes.length) return giveUp(isMaking ? MAKING : NOT_MADE);
        if (ignore) return;
        setFailure(null);
        setLoaded({ productId, clothes, color: clothes[0].color, sizeLabel: null });
      })
      .catch(() => giveUp(LOAD_FAILED));
    return () => {
      ignore = true;
    };
  }, [productId]);

  // 다른 옷을 고르면 그 옷을 불러올 때까지 입고 있던 옷을 그대로 둔다.
  const wearing = productId === null ? null : loaded;
  const cloth = wearing?.clothes.find(({ color }) => color === wearing.color) ?? null;
  const sizeLabel = cloth && (wearing?.sizeLabel ?? startSize(cloth.item, dogSize));
  const outfit = useMemo<DogOutfit | null>(
    () => (cloth && sizeLabel ? { item: cloth.item, sizeLabel, baseUrl: cloth.baseUrl } : null),
    [cloth, sizeLabel],
  );

  return {
    outfit,
    productId,
    colors: wearing?.clothes ?? [],
    color: cloth?.color ?? null,
    /** 옷을 불러오거나 입히는 중인지. 처음 입히면 몇 초 걸린다. */
    isDressing: productId !== null && (wearing?.productId !== productId || shown !== outfit),
    failure: productId === null ? failure : null,
    closeFailure: () => setFailure(null),
    pickColor: (color: string) => setLoaded((prev) => prev && { ...prev, color }),
    pickSize: (next: string) => setLoaded((prev) => prev && { ...prev, sizeLabel: next }),
    onOutfitReady: setShown,
    onWearError() {
      setFailure(WEAR_FAILED);
      wearProduct(null);
    },
  };
}
