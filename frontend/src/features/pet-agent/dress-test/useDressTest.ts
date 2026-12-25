import { useEffect, useMemo, useState } from "react";
import type { ClothItem, DogOutfit } from "@/components/dog-3d/clothItem";
import { clothUrl, fetchTestClothes } from "./api";

const FIRST_SIZE = "M";
const LIST_FAILED = "옷 목록을 불러오지 못했어요. 새로고침해 주세요.";
const WEAR_FAILED = "옷을 입히지 못했어요. 다시 눌러 주세요.";

/** 입혀 볼 옷 목록과 지금 고른 옷·사이즈 */
export function useDressTest() {
  const [clothes, setClothes] = useState<ClothItem[]>([]);
  const [productId, setProductId] = useState<string | null>(null);
  const [sizeLabel, setSizeLabel] = useState(FIRST_SIZE);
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
  const outfit = useMemo<DogOutfit | null>(
    () => (item ? { item, sizeLabel, baseUrl: clothUrl(item.productId) } : null),
    [item, sizeLabel],
  );

  return {
    clothes,
    outfit,
    sizeLabel,
    error,
    /** 다른 옷을 고르면 입히고, 입고 있는 옷을 다시 고르면 벗긴다. */
    toggle(next: ClothItem) {
      setError(null);
      setProductId(next.productId === productId ? null : next.productId);
      if (!next.sizes.some((size) => size.sizeLabel === sizeLabel)) setSizeLabel(next.sizes[0].sizeLabel);
    },
    pickSize(next: string) {
      setError(null);
      setSizeLabel(next);
    },
    /** 입히지 못하면 고르지 않은 상태로 되돌려, 다시 누르면 다시 입히게 한다. */
    onWearError() {
      setError(WEAR_FAILED);
      setProductId(null);
    },
  };
}
