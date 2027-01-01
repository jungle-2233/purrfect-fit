import { useEffect, useState } from "react";
import { firstSize } from "@/components/dog-3d/firstSize";
import { setNextOutfits } from "@/components/dog-3d/nextOutfits";
import { fetchProductClothes } from "@/components/dog-3d/productClothes";
import type { DogProfile } from "@/entities/pet/types";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import { askVerdict } from "@/entities/product/askVerdict";
import { outfitsInOrder, type Ready } from "./readyOutfits";

const MOST = 8; // 한 번에 살펴볼 상품 수

/** 이 상품의 3D 옷과, 색상마다 처음 입힐 사이즈 */
export async function readyFor(productId: string, dog: DogProfile | null): Promise<Ready> {
  const [{ clothes }, verdict] = await Promise.all([
    fetchProductClothes(productId),
    dog && askVerdict(dog, productId),
  ]);
  const outfits = clothes.map(({ item, baseUrl }) => ({ item, baseUrl, sizeLabel: firstSize(item, verdict) }));
  return { productId, outfits };
}

/**
 * 화면에 보이는 옷을 누르기 전에 미리 만들어 두게 한다. 그러면 입혀보기를 누를 때 바로 입는다.
 * @param productIds 화면에서 입혀 볼 수 있는 상품들(readyOutfits.ts의 tryOnIds)
 * @returns 상품에 마우스를 올렸을 때 부르는 함수. 누르기까지의 짧은 사이에 그 옷부터 만든다
 */
export function useReadyOutfits(
  profile: ReturnType<typeof useDogProfile>,
  productIds: string[],
  wornProductId: string | null,
) {
  const [ready, setReady] = useState<Ready[]>([]);
  const isProfileLoading = profile.status === "loading";
  const dog = profile.status === "ready" ? profile.dog : null;
  const seen = [...new Set(productIds)].slice(0, MOST);
  const wanted = (wornProductId === null || seen.includes(wornProductId) ? seen : [...seen, wornProductId]).join();

  useEffect(() => {
    if (isProfileLoading || !wanted) return;
    let ignore = false;
    Promise.allSettled(wanted.split(",").map((productId) => readyFor(productId, dog))).then((results) => {
      if (!ignore) setReady(results.flatMap((one) => (one.status === "fulfilled" ? [one.value] : [])));
    });
    return () => {
      ignore = true;
    };
  }, [wanted, isProfileLoading, dog]); // 치수를 고치면 처음 입힐 사이즈도 달라진다

  useEffect(() => setNextOutfits(outfitsInOrder(ready, wornProductId)), [ready, wornProductId]);
  useEffect(() => () => setNextOutfits([]), []);
  return (aimedId: string) => setNextOutfits(outfitsInOrder(ready, wornProductId, aimedId));
}
