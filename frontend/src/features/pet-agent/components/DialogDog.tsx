import { useEffect, useMemo, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { AnimatedDogViewer } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import { sizeOrDefault } from "../clothFit";
import { toDogSize } from "../dogSize";
import { useMyDog } from "../my-dog/useMyDog";
import { fetchProductClothes, type ProductCloth } from "../try-on/api";

const DOG_URL = "/dogs/curly-white/";

interface DialogDogProps {
  productId: string;
  photo: string;
  name: string;
  /** 고른 사이즈. 없으면 옷에 적힌 기본 사이즈를 입힌다. */
  sizeLabel?: string;
}

/** 상품 창 왼쪽: 이 옷을 입은 강아지. 3D 옷이 없거나 입히지 못하면 상품 사진을 보여 준다. */
export function DialogDog({ productId, photo, name, sizeLabel }: DialogDogProps) {
  const profile = useDogProfile();
  const myDog = useMyDog(DOG_URL);
  const [cloth, setCloth] = useState<ProductCloth | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchProductClothes(productId).then(({ clothes }) => !ignore && setCloth(clothes[0] ?? null), () => {});
    return () => {
      ignore = true;
    };
  }, [productId]);

  const outfit = useMemo<DogOutfit | null>(
    () => cloth && { item: cloth.item, sizeLabel: sizeOrDefault(cloth.item, sizeLabel), baseUrl: cloth.baseUrl },
    [cloth, sizeLabel],
  );
  const image = <AssetImage src={photo} alt={name} loading="eager" className="absolute inset-0 m-auto aspect-square h-[84%] rounded-[20px] object-cover md:h-auto md:w-[80%]" />;
  if (!outfit || myDog.isLoading || myDog.isMaking) return image;
  return (
    <>
      <div className="absolute inset-x-0 top-0 bottom-8 [&_canvas]:size-full [&_canvas]:max-w-full">
        <AnimatedDogViewer
          baseUrl={myDog.baseUrl}
          label={`${name} 입은 모습`}
          size={toDogSize(profile.status === "ready" ? profile.dog : null)}
          look={myDog.look}
          outfit={outfit}
          onOutfitError={() => setCloth(null)}
          loadingMessage="옷을 입히는 중이에요"
          still
          fallback={image}
        />
      </div>
      <p className="absolute inset-x-0 bottom-3 text-center text-[12px] text-foreground-muted">
        {outfit.item.sizesGuessed ? "사이즈표가 없어 입은 크기는 예시예요" : "입은 모습은 참고용이에요"}
      </p>
    </>
  );
}
