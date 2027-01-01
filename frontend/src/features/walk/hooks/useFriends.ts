import { useEffect, useMemo, useState } from "react";
import type { FieldFriend } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { modelUrlOf } from "@/entities/pet/coatModels";
import { openCustomDog } from "@/entities/pet/customDog";
import type { WalkMember } from "../types";

/** 사진으로 만든 3D가 없는 강아지는 기본 강아지로 나온다. */
const PLAIN = modelUrlOf("curly-white");

/** 들판에 세울 친구들. 3D를 받는 중인 친구는 빠져 있다가 다 받으면 들어온다. outfits는 참가 번호마다 입은 옷이다. */
export function useFriends(members: WalkMember[], outfits: Record<string, DogOutfit>): FieldFriend[] {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const wanted = [...new Set(members.flatMap(({ customModelId }) => customModelId ?? []))].sort().join();

  useEffect(() => {
    let isStopped = false;
    for (const id of wanted.split(",").filter(Boolean)) {
      void openCustomDog(id).then((url) => {
        if (!isStopped) setUrls((before) => ({ ...before, [id]: url ?? PLAIN }));
      });
    }
    return () => {
      isStopped = true;
    };
  }, [wanted]);

  return useMemo(
    () =>
      members.flatMap(({ memberId, customModelId, weightBandKg, walkGreeting }) => {
        const url = customModelId === null ? PLAIN : urls[customModelId];
        if (!url) return [];
        // 몸무게는 소수점을 버린 값이라 가운데로 본다
        return { id: memberId, url, weightKg: weightBandKg === null ? null : weightBandKg + 0.5, isShy: walkGreeting === "shy" || walkGreeting === "reactive", outfit: outfits[memberId] ?? null };
      }),
    [members, urls, outfits],
  );
}
