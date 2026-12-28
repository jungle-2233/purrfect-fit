import { useEffect } from "react";
import { isTouchDevice, makeEarly } from "@/components/dog-3d/earlyOutfits";
import type { DogProfile } from "@/entities/pet/types";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { useWornProduct } from "@/entities/product/wornProduct";
import { toDogSize } from "../dogSize";
import { fetchRecommendations } from "../api";
import { pickHomeProducts } from "../homeProducts";
import { FIRST_VISIT } from "../hooks/useRecommendationWorkspace";
import { savedDogs } from "../my-dog/savedDogs";
import { earlyIds, outfitsInOrder, tryOnIds } from "./readyOutfits";
import { readyFor } from "./useReadyOutfits";

/** 내 옷장을 처음 열면 보일 옷들 */
function firstClothes(dog: DogProfile): string[] {
  const evaluation = fetchRecommendations({ pet: dog, ...FIRST_VISIT });
  return tryOnIds("recommend", pickHomeProducts(evaluation, FIRST_VISIT.categoryTab));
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
      const ids = earlyIds([wornProductId, ...(isDressingRoom ? [] : [productId, ...firstClothes(dog)])], isTouchDevice());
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
