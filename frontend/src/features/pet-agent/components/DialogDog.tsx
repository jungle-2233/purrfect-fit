import { useContext, useEffect, useMemo, useState } from "react";
import { AssetImage } from "@/components/AssetImage";
import type { FitLines } from "@/components/dog-3d/AnimatedDogViewer";
import { BorrowedDogViewer } from "@/components/dog-3d/BorrowedDogViewer";
import type { DogOutfit } from "@/components/dog-3d/clothItem";
import { firstSize, sizeOrDefault } from "@/components/dog-3d/firstSize";
import { fetchProductClothes, lastClothes, type ProductCloth } from "@/components/dog-3d/productClothes";
import { useShownStage } from "@/components/dog-3d/shownStage";
import { toMemberDog } from "@/entities/pet/memberDog";
import type { ProductSizeVerdict, SizeVerdict } from "@/entities/product/sizeVerdict";
import { fitLabels } from "../fitMarks";
import { PageProfile } from "../pageProfile";
import { FitLabels } from "./FitLabels";
import type { ConversationFitting } from "../productConclusion";

interface DialogDogProps {
  productId: string;
  photo: string;
  name: string;
  /** 고른 사이즈. 없으면 입혀보기처럼 productVerdict로 처음 입힐 사이즈를 정한다. */
  sizeLabel?: string;
  productVerdict: ProductSizeVerdict | null;
  color?: string;
  /** 결론에서 말하는 사이즈의 판정. 이 사이즈를 입혔을 때만 어디가 끼고 남는지 보여 준다. */
  verdict?: SizeVerdict;
  measurements?: ConversationFitting["measurements"] | null;
}

/** 상품 창 왼쪽: 이 옷을 입은 강아지와 끼거나 남는 부위. 3D 옷이 없거나 입히지 못하면 상품 사진을 보여 준다. */
export function DialogDog({ productId, photo, name, sizeLabel, productVerdict, color, verdict, measurements }: DialogDogProps) {
  const profile = useContext(PageProfile);
  const dog = profile.status === "ready" ? profile.dog : null;
  const { stage } = useShownStage();
  const [clothes, setClothes] = useState(() => lastClothes(productId));
  const [failed, setFailed] = useState<ProductCloth | null>(null);
  const [worn, setWorn] = useState<DogOutfit | null>(null);
  const [lines, setLines] = useState<FitLines | null>(null);
  const chosen = clothes && (color ? clothes.find(c => c.color === color) : clothes[0]);
  const cloth = chosen && chosen !== failed ? chosen : null;

  useEffect(() => {
    if (clothes) return;
    let ignore = false;
    fetchProductClothes(productId).then((found) => {
      if (!ignore) setClothes(found.clothes);
    }, () => {});
    return () => {
      ignore = true;
    };
  }, [productId, clothes]);

  const wornSize = cloth && (sizeLabel ? sizeOrDefault(cloth.item, sizeLabel) : firstSize(cloth.item, productVerdict));
  const outfit = useMemo<DogOutfit | null>(
    () => (cloth && wornSize ? { item: cloth.item, sizeLabel: wornSize, baseUrl: cloth.baseUrl } : null),
    [cloth, wornSize],
  );
  // 사이즈를 바꾸면 새 옷을 다 입힌 뒤에 보여 준다. 그 전에는 앞의 옷에 새 판정이 붙는다.
  const isShown = outfit !== null && worn === outfit && outfit.sizeLabel === verdict?.sizeLabel;
  const labels = useMemo(() => isShown && verdict && dog && measurements !== null
    ? fitLabels(verdict, { ...toMemberDog(dog), ...measurements }) : [], [isShown, verdict, dog, measurements]);
  const image = <AssetImage src={photo} alt={name} loading="eager" className="absolute inset-0 m-auto aspect-square h-[84%] rounded-[20px] object-cover md:h-auto md:w-[80%]" />;
  if (!outfit || !stage) return image; // 화면의 강아지가 아직 없으면 사진을 보여 준다
  return (
    <>
      <div className="absolute inset-x-0 top-0 bottom-8">
        <BorrowedDogViewer
          stage={stage}
          label={`${name} 입은 모습`}
          outfit={outfit}
          onOutfitReady={setWorn}
          fitMarks={labels}
          onFitLines={setLines}
          onOutfitError={() => setFailed(cloth)}
          loadingMessage="옷을 입히는 중이에요"
        />
        {lines && <FitLabels labels={labels} lines={lines} />}
      </div>
      <p className="absolute inset-x-0 bottom-3 text-center text-[12px] text-foreground-muted">
        {outfit.item.sizesGuessed ? "사이즈표가 없어 입은 크기는 예시예요" : "입은 모습은 참고용이에요"}
      </p>
    </>
  );
}
