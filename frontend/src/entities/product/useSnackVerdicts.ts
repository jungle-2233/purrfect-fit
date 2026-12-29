import { useEffect, useState } from "react";
import type { MemberDog } from "@/entities/pet/memberDog";
import { fetchSnackVerdict, type SnackVerdicts } from "./snackVerdict";

/**
 * 상품마다 간식 판정을 묻는다. 모두 답할 때까지 null이고, 못 불러온 상품은 "failed"다.
 * 먹는 상품만 넣는다. 다른 상품은 API가 422로 답한다.
 */
export function useSnackVerdicts(dog: MemberDog | null, productIds: string[]): SnackVerdicts | null {
  const petId = dog?.petId ?? null;
  const ids = productIds.join(",");
  // 알레르기를 고치면 예전 판정을 보여 주지 않고 다시 묻는다.
  const key = JSON.stringify([petId, dog?.allergyStatus, dog?.allergies, ids]);
  const [loaded, setLoaded] = useState<{ key: string; verdicts: SnackVerdicts }>({ key: "", verdicts: {} });
  const nothingToAsk = petId === null || ids === "";

  useEffect(() => {
    if (petId === null || ids === "") return;
    let ignore = false;
    Promise.all(ids.split(",").map((id) =>
      fetchSnackVerdict(petId, id).catch(() => "failed" as const).then((verdict) => [id, verdict] as const),
    )).then((entries) => {
      if (!ignore) setLoaded({ key, verdicts: Object.fromEntries(entries) });
    });
    return () => {
      ignore = true;
    };
  }, [key, petId, ids]);

  if (nothingToAsk) return {};
  return loaded.key === key ? loaded.verdicts : null;
}
