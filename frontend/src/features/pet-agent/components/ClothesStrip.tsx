import { AssetImage } from "@/components/AssetImage";
import { wearProduct, wornPicture } from "@/entities/product/wornProduct";
import type { CatalogProduct } from "../types";

interface ClothesStripProps {
  clothes: CatalogProduct[];
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
}

interface LookProps {
  picture: string;
  fallback?: string;
  label: string;
  isOn: boolean;
  onPick: () => void;
}

function Look({ picture, fallback, label, isOn, onPick }: LookProps) {
  return (
    <li className="shrink-0">
      <button
        type="button"
        aria-pressed={isOn}
        onClick={onPick}
        className={`flex h-[76px] items-center gap-2 rounded-[22px] pl-2 pr-3.5 text-left text-foreground transition ${
          isOn ? "bg-white ring-2 ring-brand" : "bg-white/45 hover:bg-white/80"
        }`}
      >
        <AssetImage src={picture} fallbackSrc={fallback} alt="" loading="eager" className="h-[62px] w-[68px] rounded-[14px] object-contain" />
        <span className="max-w-[64px] text-balance break-keep text-[13px] font-semibold leading-[18px]">{label}</span>
      </button>
    </li>
  );
}

/** 상품 이름에서 브랜드를 뺀다. 예: "도그웨그 트위드\n하네스 조끼" → "트위드 하네스 조끼" */
const shortName = (name: string) => name.split(/\s+/).slice(1).join(" ") || name;

/** 무대 아래의 입은 모습 목록. 누르면 바로 입고, 다시 누르거나 "안 입은 모습"을 누르면 벗는다. */
export function ClothesStrip({ clothes, wornProductId, onTryOn }: ClothesStripProps) {
  return (
    <section aria-label="입혀볼 옷" className="min-w-0">
      {/* 넘치면 옆으로 넘기고, 남으면 가운데에 둔다. */}
      <ul className="mx-auto flex w-fit max-w-full gap-2 overflow-x-auto p-1 [scrollbar-width:none]">
        {clothes.map(({ productId, name, imageUrl }) => (
          <Look key={productId} picture={wornPicture(productId)} fallback={imageUrl} label={shortName(name)}
            isOn={productId === wornProductId} onPick={() => onTryOn(productId)} />
        ))}
        <Look picture={wornPicture(null)} label="안 입은 모습" isOn={wornProductId === null} onPick={() => wearProduct(null)} />
      </ul>
    </section>
  );
}
