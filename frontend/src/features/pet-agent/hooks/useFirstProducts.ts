import { useEffect, useState } from "react";
import { fetchPreparedIds } from "@/components/dog-3d/productClothes";
import type { DogProfile } from "@/entities/pet/types";
import type { useDogProfile } from "@/entities/pet/useDogProfile";
import { fetchFirstProducts } from "../api";
import { dogKey } from "../firstProducts";
import type { HomeProduct } from "../types";

type Loaded = { key: string; products: HomeProduct[] };

// 다른 화면에 갔다가 돌아왔을 때 바로 보여 주고 스크롤 자리도 지키려고 마지막 답을 남겨 둔다.
let last: Loaded | null = null;

/** 이 강아지의 추천 상품을 새로 받는다. */
async function load(dog: DogProfile): Promise<HomeProduct[]> {
  const products = await fetchFirstProducts(dog.petId, await fetchPreparedIds());
  last = { key: dogKey(dog), products };
  return products;
}

/** 받아 둔 추천 상품이 있으면 그것을, 없으면 새로 받는다. */
export async function getFirstProducts(dog: DogProfile): Promise<HomeProduct[]> {
  return last?.key === dogKey(dog) ? last.products : load(dog);
}

/**
 * DB에서 고른 첫 추천 상품. 받는 중이면 "loading"이다.
 * 로그인하지 않았거나 강아지가 없거나 받지 못했으면 null이고, 이때는 예시 상품을 보여 준다.
 */
export function useFirstProducts(profile: ReturnType<typeof useDogProfile>): HomeProduct[] | "loading" | null {
  const dog = profile.status === "ready" ? profile.dog : null;
  const key = dog && dogKey(dog);
  const [loaded, setLoaded] = useState<{ key: string; products: HomeProduct[] | null } | null>(null);

  useEffect(() => {
    if (!dog) return;
    let ignore = false;
    const key = dogKey(dog);
    load(dog)
      .catch((error: unknown) => {
        console.warn("추천 상품을 불러오지 못해 예시 상품을 보여 줘요.", error);
        return last?.key === key ? last.products : null;
      })
      .then((products) => {
        if (!ignore) setLoaded({ key, products });
      });
    return () => {
      ignore = true;
    };
  }, [dog]);

  if (profile.status === "loading") return "loading";
  if (key === null) return null;
  if (loaded?.key === key) return loaded.products;
  return last?.key === key ? last.products : "loading";
}
