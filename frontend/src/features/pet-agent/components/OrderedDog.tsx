"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatedDogViewer } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { FailedDog } from "@/components/dog-3d/FailedDog";
import { fetchProductClothes } from "@/components/dog-3d/productClothes";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { withParticle } from "@/lib/particle";
import { toDogSize } from "../dogSize";
import { MakingStage } from "../my-dog/MakingStage";
import { useMyDog } from "../my-dog/useMyDog";
import { orderedOutfit } from "../try-on/orderedOutfit";

const DOG_URL = "/dogs/curly-white/";

type Item = { productId: string; name: string; option: string };
type Worn = { name: string; outfit: DogOutfit };

interface OrderedDogProps {
  /** 주문한 상품들. 주문이 바뀔 때만 새 배열을 넘긴다. */
  items: Item[];
  /** 3D를 열지 못했을 때 보여 줄 사진 */
  fallback: ReactNode;
}

/** 3D 옷이 있는 첫 상품. 없으면 null */
async function findWorn(items: Item[]): Promise<Worn | null> {
  // 한꺼번에 조회하고, 주문한 순서대로 답을 확인한다.
  const answers = items.map(({ productId }) => fetchProductClothes(productId).catch(() => null));
  for (const [index, { name, option }] of items.entries()) {
    const found = await answers[index];
    const outfit = found && orderedOutfit(found.clothes, option);
    if (outfit) return { name, outfit };
  }
  return null;
}

/** 주문 완료 화면에서 주문한 옷을 입은 강아지. 부모 크기를 꽉 채운다. 간식만 주문했으면 옷 없이, 3D를 만들지 못했으면 올린 사진을 보여 준다. */
export function OrderedDog({ items, fallback }: OrderedDogProps) {
  const profile = useDogProfile();
  const myDog = useMyDog(DOG_URL);
  const [worn, setWorn] = useState<Worn | null>();
  const [shown, setShown] = useState<DogOutfit | null>(null); // 다 입힌 옷. 입기 전이나 사진으로 바뀌었을 때는 설명을 적지 않는다

  useEffect(() => {
    let ignore = false;
    void findWorn(items).then((found) => {
      if (!ignore) setWorn(found);
    });
    return () => {
      ignore = true;
    };
  }, [items]);

  if (myDog.failure) return <FailedDog sticker={myDog.sticker} photo={myDog.photo} failure={myDog.failure} onRetry={myDog.retry} />;
  if (profile.status === "loading" || worn === undefined || myDog.isLoading || myDog.isMaking) {
    return <MakingStage message={myDog.isMaking ? "내 강아지를 만드는 중이에요" : null} />;
  }
  return (
    <figure className="flex size-full flex-col items-center gap-3">
      <div className="min-h-0 w-full flex-1">
        <AnimatedDogViewer
          baseUrl={myDog.baseUrl}
          label={worn ? `${worn.name} 입은 모습` : "강아지 미리보기"}
          size={toDogSize(profile.status === "ready" ? profile.dog : null)}
          look={myDog.look}
          outfit={worn?.outfit}
          onOutfitReady={setShown}
          onOutfitError={() => setWorn(null)}
          loadingMessage={worn ? "옷을 입히는 중이에요" : "강아지를 불러오는 중이에요"}
          still // 돌려 볼 때만 다시 그려서, 가만히 두면 CPU와 GPU를 거의 쓰지 않는다
          fallback={fallback}
        />
      </div>
      {worn && ( // 설명이 나올 때 강아지가 움직이지 않게 자리를 비워 둔다
        <figcaption className={`rounded-full bg-white px-4 py-2 text-center text-[13px] font-semibold text-foreground-muted ${shown === worn.outfit ? "" : "invisible"}`}>
          주문한 {withParticle(worn.name, "을", "를")} 입은 모습이에요
        </figcaption>
      )}
    </figure>
  );
}
