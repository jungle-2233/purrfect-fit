import { useEffect, useMemo, useState } from "react";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { outfitOf, type Worn } from "../outfit";

const keyOf = ({ productId, color, sizeLabel }: Worn) => JSON.stringify([productId, color, sizeLabel]);
const wornOf = (key: string): Worn => {
  const [productId, color, sizeLabel] = JSON.parse(key) as [string, string | null, string];
  return { productId, color, sizeLabel };
};

/** 친구들이 입은 3D 옷(참가 번호 → 옷). 아직 못 불러왔거나 입힐 수 없는 옷은 없다. 같은 옷이면 늘 같은 객체를 준다. */
export function useOutfits(worn: Readonly<Record<string, Worn | null>>): Record<string, DogOutfit> {
  const [found, setFound] = useState<Record<string, DogOutfit | null>>({});
  const wanted = JSON.stringify([...new Set(Object.values(worn).flatMap((one) => (one ? keyOf(one) : [])))].sort());

  useEffect(() => {
    let isStopped = false;
    for (const key of JSON.parse(wanted) as string[]) {
      outfitOf(wornOf(key)).then(
        (outfit) => { if (!isStopped) setFound((before) => (before[key] ? before : { ...before, [key]: outfit })); },
        (error: unknown) => console.error("친구가 입은 옷을 불러오지 못했어요.", error),
      );
    }
    return () => {
      isStopped = true;
    };
  }, [wanted]);

  return useMemo(
    () => Object.fromEntries(Object.entries(worn).flatMap(([memberId, one]) => {
      const outfit = one && found[keyOf(one)];
      return outfit ? [[memberId, outfit]] : [];
    })),
    [worn, found],
  );
}
