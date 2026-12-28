import { useEffect, useState } from "react";
import { setNextOutfits } from "@/components/dog-3d/nextOutfits";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import { fetchSizeVerdict } from "@/entities/product/sizeVerdict";
import { fetchProductClothes } from "./api";
import { outfitsInOrder, type Ready } from "./readyOutfits";
import { firstSize } from "./tryOnState";

const MOST = 8; // 한 번에 살펴볼 상품 수

/** 이 상품의 3D 옷과, 색상마다 처음 입힐 사이즈 */
export async function readyFor(productId: string, petId: string | null): Promise<Ready> {
  const [{ clothes }, verdict] = await Promise.all([
    fetchProductClothes(productId),
    petId === null ? null : fetchSizeVerdict(petId, productId).catch(() => null),
  ]);
  const outfits = clothes.map(({ item, baseUrl }) => ({ item, baseUrl, sizeLabel: firstSize(item, verdict) }));
  return { productId, outfits };
}

/**
 * 화면에 보이는 옷을 누르기 전에 미리 만들어 두게 한다. 그러면 입혀보기를 누를 때 바로 입는다.
 * @param productIds 화면에서 입혀 볼 수 있는 상품들(readyOutfits.ts의 tryOnIds)
 */
export function useReadyOutfits(
  profile: ReturnType<typeof useDogProfile>,
  productIds: string[],
  wornProductId: string | null,
) {
  const [ready, setReady] = useState<Ready[]>([]);
  const isProfileLoading = profile.status === "loading";
  const dog = profile.status === "ready" ? profile.dog : null;
  const petId = dog?.petId ?? null;
  // 치수를 고치면 처음 입힐 사이즈도 달라진다.
  const measures = [dog?.neckCm, dog?.chestCm, dog?.backCm].join("/");
  const seen = [...new Set(productIds)].slice(0, MOST);
  const wanted = (wornProductId === null || seen.includes(wornProductId) ? seen : [...seen, wornProductId]).join();

  useEffect(() => {
    if (isProfileLoading || !wanted) return;
    let ignore = false;
    Promise.allSettled(wanted.split(",").map((productId) => readyFor(productId, petId))).then((results) => {
      if (!ignore) setReady(results.flatMap((one) => (one.status === "fulfilled" ? [one.value] : [])));
    });
    return () => {
      ignore = true;
    };
  }, [wanted, isProfileLoading, petId, measures]);

  useEffect(() => setNextOutfits(outfitsInOrder(ready, wornProductId)), [ready, wornProductId]);
  useEffect(() => () => setNextOutfits([]), []);
}
