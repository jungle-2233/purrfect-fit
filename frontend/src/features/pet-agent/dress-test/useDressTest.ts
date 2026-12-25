import { useEffect, useMemo, useState } from "react";
import type { DogSize } from "@/components/dog-3d/AnimatedDogViewer";
import type { ClothItem, DogOutfit } from "@/components/dog-3d/clothItem";
import { clothUrl, fetchTestClothes } from "./api";
import { noteFit, pickSize } from "./clothFit";

const FIRST_SIZE = "M"; // 추천할 수 없을 때 처음 입히는 사이즈
const LIST_FAILED = "옷 목록을 불러오지 못했어요. 새로고침해 주세요.";
const WEAR_FAILED = "옷을 입히지 못했어요. 다시 눌러 주세요.";

/** 입혀 볼 옷 목록과 지금 고른 옷·사이즈. dogSize는 사이즈표와 비교할 치수이고, 아직 모르면 null */
export function useDressTest(dogSize: DogSize | null) {
  const [clothes, setClothes] = useState<ClothItem[]>([]);
  const [productId, setProductId] = useState<string | null>(null);
  // 직접 고른 사이즈. 고르기 전(null)에는 강아지에게 맞는 사이즈를 따라간다.
  const [chosenSize, setChosenSize] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchTestClothes()
      .then((items) => {
        if (!ignore) setClothes(items);
      })
      .catch(() => {
        if (!ignore) setError(LIST_FAILED);
      });
    return () => {
      ignore = true;
    };
  }, []);

  const item = clothes.find((cloth) => cloth.productId === productId) ?? null;
  const sizeLabel = chosenSize ?? (item ? firstSize(item, dogSize) : FIRST_SIZE);
  const outfit = useMemo<DogOutfit | null>(
    () => (item ? { item, sizeLabel, baseUrl: clothUrl(item.productId) } : null),
    [item, sizeLabel],
  );

  return {
    clothes,
    outfit,
    sizeLabel,
    fit: item && dogSize ? noteFit(item, sizeLabel, dogSize) : null,
    error,
    /** 다른 옷을 고르면 입히고, 입고 있는 옷을 다시 고르면 벗긴다. */
    toggle(next: ClothItem) {
      setError(null);
      setProductId(next.productId === productId ? null : next.productId);
      setChosenSize(null);
    },
    pickSize(next: string) {
      setError(null);
      setChosenSize(next);
    },
    /** 입히지 못하면 고르지 않은 상태로 되돌려, 다시 누르면 다시 입히게 한다. */
    onWearError() {
      setError(WEAR_FAILED);
      setProductId(null);
    },
  };
}

function firstSize(item: ClothItem, dogSize: DogSize | null): string {
  const pick = dogSize && pickSize(item, dogSize);
  if (pick) return pick.sizeLabel;
  return (item.sizes.find((size) => size.sizeLabel === FIRST_SIZE) ?? item.sizes[0]).sizeLabel;
}
