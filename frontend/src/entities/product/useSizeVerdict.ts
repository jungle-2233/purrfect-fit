import { useEffect, useState } from "react";
import { fetchSizeVerdict, type ProductSizeVerdict } from "./sizeVerdict";
import type { DogProfile } from "@/entities/pet/types";

export type SizeVerdictState = { status: "loading" } | { status: "failed" } | { status: "ready"; verdict: ProductSizeVerdict };

const LOADING: SizeVerdictState = { status: "loading" };

type Dog = Pick<DogProfile, "petId" | "neckCm" | "chestCm" | "backCm" | "weightKg" | "breed">;

/** dog가 null이면 묻지 않고 기다린다. */
export function useSizeVerdict(dog: Dog | null, productId: string): SizeVerdictState {
  const petId = dog?.petId ?? null;
  // 치수나 예상 사이즈에 쓰는 몸무게, 견종을 고치면 예전 판정을 보여 주지 않고 다시 묻는다.
  const key = [petId, dog?.neckCm, dog?.chestCm, dog?.backCm, dog?.weightKg, dog?.breed, productId].join("/");
  const [loaded, setLoaded] = useState<{ key: string; state: SizeVerdictState }>({ key: "", state: LOADING });

  useEffect(() => {
    if (petId === null) return;
    let ignore = false;
    fetchSizeVerdict(petId, productId)
      .then((verdict): SizeVerdictState => ({ status: "ready", verdict }))
      .catch((): SizeVerdictState => ({ status: "failed" }))
      .then((state) => {
        if (!ignore) setLoaded({ key, state });
      });
    return () => {
      ignore = true;
    };
  }, [key, petId, productId]);

  return loaded.key === key ? loaded.state : LOADING;
}
