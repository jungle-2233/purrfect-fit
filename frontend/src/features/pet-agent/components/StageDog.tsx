import { useContext, useEffect, useMemo, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import { AnimatedDogViewer, type FitLines } from "@/components/dog-3d/AnimatedDogViewer";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { firstSize, sizeOrDefault } from "@/components/dog-3d/firstSize";
import type { ProductCloth } from "@/components/dog-3d/productClothes";
import { useShownStage } from "@/components/dog-3d/shownStage";
import { toMemberDog } from "@/entities/pet/memberDog";
import type { ProductSizeVerdict, SizeVerdict } from "@/entities/product/sizeVerdict";
import { toDogSize } from "../dogSize";
import { fitLabels } from "../fitMarks";
import { useMyDog } from "../my-dog/useMyDog";
import { PageProfile } from "../pageProfile";
import { FitLabels } from "./FitLabels";

const DOG_URL = "/dogs/curly-white/";

interface StageDogProps {
  /** 입힐 3D 옷. 없으면 상품 사진을 보여 준다. */
  cloth?: ProductCloth;
  photo: string;
  name: string;
  /** 고른 사이즈. 없으면 입혀보기처럼 productVerdict로 처음 입힐 사이즈를 정한다. */
  sizeLabel?: string;
  productVerdict: ProductSizeVerdict | null;
  /** 결론에서 말하는 사이즈의 판정. 이 사이즈를 입혔을 때만 어디가 끼고 남는지 보여 준다. */
  verdict?: SizeVerdict;
}

/** 옷 상세의 강아지. 상품 창(DialogDog)과 달리 빌려 올 강아지가 화면에 없어서 직접 띄운다. */
export function StageDog({ cloth, photo, name, sizeLabel, productVerdict, verdict }: StageDogProps) {
  const profile = useContext(PageProfile);
  const dog = profile.status === "ready" ? profile.dog : null;
  const myDog = useMyDog(DOG_URL);
  const { stage } = useShownStage();
  const [failed, setFailed] = useState<ProductCloth | null>(null);
  const [worn, setWorn] = useState<DogOutfit | null>(null);
  const [lines, setLines] = useState<FitLines | null>(null);

  const wornSize = cloth && (sizeLabel ? sizeOrDefault(cloth.item, sizeLabel) : firstSize(cloth.item, productVerdict));
  const outfit = useMemo<DogOutfit | null>(
    () => (cloth && wornSize && cloth !== failed ? { item: cloth.item, sizeLabel: wornSize, baseUrl: cloth.baseUrl } : null),
    [cloth, failed, wornSize],
  );
  // 사이즈를 바꾸면 새 옷을 다 입힌 뒤에 보여 준다. 그 전에는 앞의 옷에 새 판정이 붙는다.
  const isShown = outfit !== null && worn === outfit && outfit.sizeLabel === verdict?.sizeLabel;
  const labels = useMemo(() => (isShown && verdict && dog ? fitLabels(verdict, toMemberDog(dog)) : []), [isShown, verdict, dog]);
  useEffect(() => {
    stage?.setFitMarks(labels, setLines);
  }, [stage, labels]);

  const image = <AssetImage src={photo} alt={name} loading="eager" className="absolute inset-0 m-auto aspect-square h-[84%] rounded-[20px] object-cover md:h-auto md:w-[80%]" />;
  // 내 강아지의 3D를 만들지 못했으면 다른 강아지에게 입히지 않는다
  if (!outfit || myDog.isLoading || myDog.isMaking || myDog.failure) return image;
  return (
    <>
      <div className="absolute inset-x-0 top-0 bottom-8">
        <AnimatedDogViewer
          baseUrl={myDog.baseUrl}
          label={`${name} 입은 모습`}
          size={toDogSize(dog)}
          look={myDog.look}
          outfit={outfit}
          onOutfitReady={setWorn}
          onOutfitError={() => setFailed(cloth ?? null)}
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
