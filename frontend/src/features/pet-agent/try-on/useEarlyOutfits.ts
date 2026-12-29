import { useEffect } from "react";
import { isTouchDevice, makeEarly } from "@/components/dog-3d/earlyOutfits";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useWornProduct } from "@/entities/product/wornProduct";
import { toDogSize } from "../dogSize";
import { pickTab } from "../firstProducts";
import { fetchRecommendations } from "../api";
import { pickHomeProducts, pickStageClothes } from "../homeProducts";
import { getFirstProducts } from "../hooks/useFirstProducts";
import { FIRST_VISIT } from "../hooks/useRecommendationWorkspace";
import { savedDogs } from "../my-dog/savedDogs";
import { earlyIds, outfitsInOrder, tryOnIds } from "./readyOutfits";
import { readyFor } from "./useReadyOutfits";

/** 펫 에이전트를 처음 열면 보일 옷들 */
async function firstClothes(dog: DogProfile): Promise<string[]> {
  const products = await getFirstProducts(dog).then(
    (found) => pickStageClothes(pickTab(found, "clothes")),
    () => pickStageClothes(pickHomeProducts(fetchRecommendations({ pet: dog, ...FIRST_VISIT, categoryTab: "clothes" }))), // 화면도 예시 상품을 보여 준다
  );
  return tryOnIds("recommend", products);
}

/**
 * 등록한 강아지가 곧 입을 것 같은 옷을 미리 만들어 둔다.
 * @param isDressingRoom 3D 강아지가 나오는 화면인지. 거기서는 그 화면이 직접 만들므로, 들어올 때 입은 옷만 마저 만든다
 * @param productId 지금 보고 있는 상품 상세. 다른 화면이면 null
 */
export function useEarlyOutfits(isDressingRoom: boolean, productId: string | null) {
  const profile = useDogProfile();
  const dog = profile.status === "ready" ? profile.dog : null;
  const wornProductId = useWornProduct();

  useEffect(() => {
    if (!dog) return;
    let ignore = false;
    async function prepare(dog: DogProfile) {
      const ids = earlyIds([wornProductId, ...(isDressingRoom ? [] : [productId, ...(await firstClothes(dog))])], isTouchDevice());
      const [dogs, ...results] = await Promise.all([
        savedDogs(dog),
        ...ids.map((id) => readyFor(id, dog.petId).catch(() => null)),
      ]);
      if (ignore || !dogs.length) return;
      const ready = results.filter((one) => one !== null);
      makeEarly({ dogs, size: toDogSize(dog), outfits: outfitsInOrder(ready, null) }, isDressingRoom);
    }
    prepare(dog).catch((error: unknown) => console.warn("옷을 미리 만들지 못했어요. 입혀볼 때 만들어요.", error));
    return () => {
      ignore = true;
    };
  }, [dog, wornProductId, productId, isDressingRoom]);
}
