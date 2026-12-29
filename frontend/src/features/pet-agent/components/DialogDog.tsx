import { useEffect, useMemo, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { AnimatedDogViewer, type FitLines } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { toMemberDog } from "@/entities/pet/memberDog";
import { useDogProfile } from "@/entities/pet/useDogProfile";
import type { SizeVerdict } from "@/entities/product/sizeVerdict";
import { sizeOrDefault } from "../clothFit";
import { toDogSize } from "../dogSize";
import { fitLabels } from "../fitMarks";
import { useMyDog } from "../my-dog/useMyDog";
import { fetchProductClothes, type ProductCloth } from "../try-on/api";
import { FitLabels } from "./FitLabels";

const DOG_URL = "/dogs/curly-white/";

interface DialogDogProps {
  productId: string;
  photo: string;
  name: string;
  /** 고른 사이즈. 없으면 옷에 적힌 기본 사이즈를 입힌다. */
  sizeLabel?: string;
  color?: string;
  /** 결론에서 말하는 사이즈의 판정. 이 사이즈를 입혔을 때만 어디가 끼고 남는지 보여 준다. */
  verdict?: SizeVerdict;
}

/** 상품 창 왼쪽: 이 옷을 입은 강아지와 끼거나 남는 부위. 3D 옷이 없거나 입히지 못하면 상품 사진을 보여 준다. */
export function DialogDog({ productId, photo, name, sizeLabel, color, verdict }: DialogDogProps) {
  const profile = useDogProfile();
  const myDog = useMyDog(DOG_URL);
  const dog = profile.status === "ready" ? profile.dog : null;
  const [cloth, setCloth] = useState<ProductCloth | null>(null);
  const [worn, setWorn] = useState<DogOutfit | null>(null);
  const [lines, setLines] = useState<FitLines | null>(null);

  useEffect(() => {
    let ignore = false;
    fetchProductClothes(productId).then(({ clothes }) => {
      if (ignore) return;
      const chosen = color ? clothes.find(c => c.color === color) : clothes[0];
      setCloth(chosen ?? null);
    }, () => {});
    return () => {
      ignore = true;
    };
  }, [productId, color]);

  const outfit = useMemo<DogOutfit | null>(
    () => cloth && { item: cloth.item, sizeLabel: sizeOrDefault(cloth.item, sizeLabel), baseUrl: cloth.baseUrl },
    [cloth, sizeLabel],
  );
  // 사이즈를 바꾸면 새 옷을 다 입힌 뒤에 보여 준다. 그 전에는 앞의 옷에 새 판정이 붙는다.
  const isShown = outfit !== null && worn === outfit && outfit.sizeLabel === verdict?.sizeLabel;
  const labels = useMemo(() => (isShown && verdict && dog ? fitLabels(verdict, toMemberDog(dog)) : []), [isShown, verdict, dog]);
  const image = <AssetImage src={photo} alt={name} loading="eager" className="absolute inset-0 m-auto aspect-square h-[84%] rounded-[20px] object-cover md:h-auto md:w-[80%]" />;
  if (!outfit || myDog.isLoading || myDog.isMaking) return image;
  return (
    <>
      <div className="absolute inset-x-0 top-0 bottom-8 [&_canvas]:size-full [&_canvas]:max-w-full">
        <AnimatedDogViewer
          baseUrl={myDog.baseUrl}
          label={`${name} 입은 모습`}
          size={toDogSize(dog)}
          look={myDog.look}
          outfit={outfit}
          onOutfitReady={setWorn}
          fitMarks={labels}
          onFitLines={setLines}
          onOutfitError={() => setCloth(null)}
          loadingMessage="옷을 입히는 중이에요"
          still
          fallback={image}
        />
        {lines && <FitLabels labels={labels} lines={lines} />}
      </div>
      <p className="absolute inset-x-0 bottom-3 text-center text-[12px] text-foreground-muted">
        {outfit.item.sizesGuessed ? "사이즈표가 없어 입은 크기는 예시예요" : "입은 모습은 참고용이에요"}
      </p>
    </>
  );
}
