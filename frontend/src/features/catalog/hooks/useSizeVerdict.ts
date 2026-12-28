import { useEffect, useState } from "react";
import { fetchSizeVerdict, type ProductSizeVerdict } from "@/entities/product/sizeVerdict";
import type { MemberDog } from "../types";

type State = { status: "loading" } | { status: "failed" } | { status: "ready"; verdict: ProductSizeVerdict };

const LOADING: State = { status: "loading" };

export function useSizeVerdict(dog: MemberDog, productId: string): State {
  const { petId, neckCm, chestCm, backCm } = dog;
  // 치수를 고치면 예전 판정을 보여 주지 않고 다시 묻는다.
  const key = [petId, neckCm, chestCm, backCm, productId].join("/");
  const [loaded, setLoaded] = useState<{ key: string; state: State }>({ key: "", state: LOADING });

  useEffect(() => {
    let ignore = false;
    fetchSizeVerdict(petId, productId)
      .then((verdict): State => ({ status: "ready", verdict }))
      .catch((): State => ({ status: "failed" }))
      .then((state) => {
        if (!ignore) setLoaded({ key, state });
      });
    return () => {
      ignore = true;
    };
  }, [key, petId, productId]);

  return loaded.key === key ? loaded.state : LOADING;
}
