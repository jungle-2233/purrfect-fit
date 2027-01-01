import { useEffect, useState } from "react";
import { fetchClothStatus } from "@/components/dog-3d/productClothes";
import { fetchPurchasedItems } from "@/entities/order/purchases";
import { clothesToWear, type BoughtCloth } from "../closet";

export type Closet = {
  clothes: BoughtCloth[];
  /** 입힐 수 있는지 확인하지 못한 상품이 있다. */
  isPartial: boolean;
};

async function findCloset(): Promise<Closet> {
  const items = await fetchPurchasedItems();
  const ids = [...new Set(items.map(({ productId }) => productId))];
  const statuses = new Map(await Promise.all(ids.map(async (id) => [id, await fetchClothStatus(id)] as const)));
  return { clothes: clothesToWear(items, statuses), isPartial: [...statuses.values()].includes(null) };
}

/** 샀던 옷 가운데 강아지에게 입힐 수 있는 것. 불러오는 중이면 null, 못 불러왔으면 "failed" */
export function useCloset(): Closet | "failed" | null {
  const [closet, setCloset] = useState<Closet | "failed" | null>(null);
  useEffect(() => {
    let ignore = false;
    findCloset().then(
      (next) => { if (!ignore) setCloset(next); },
      (error: unknown) => {
        console.error("샀던 옷을 불러오지 못했어요.", error);
        if (!ignore) setCloset("failed");
      },
    );
    return () => {
      ignore = true;
    };
  }, []);
  return closet;
}
