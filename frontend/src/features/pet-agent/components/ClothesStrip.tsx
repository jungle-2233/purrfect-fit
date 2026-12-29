import { AssetImage } from "@/components/AssetImage";
import { wearProduct } from "@/entities/product/wornProduct";
import { shortName } from "../homeProducts";
import type { HomeProduct } from "../types";

interface ClothesStripProps {
  clothes: HomeProduct[] | "loading";
  emptyText: string;
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
}

interface LookProps {
  /** 상품 사진. 없으면 글자만 보여 준다 */
  photo?: string;
  label: string;
  /** 마우스를 올리면 보이는 전체 이름 */
  title?: string;
  isOn: boolean;
  onPick: () => void;
}

function Look({ photo, label, title, isOn, onPick }: LookProps) {
  return (
    <li className="shrink-0">
      <button
        type="button"
        aria-pressed={isOn}
        title={title}
        onClick={onPick}
        className={`flex h-[76px] items-center gap-2.5 rounded-[22px] px-3.5 text-left text-foreground transition ${
          isOn ? "bg-white ring-2 ring-brand" : "bg-white/45 hover:bg-white/80"
        }`}
      >
        {photo && <AssetImage src={photo} alt="" loading="eager" className="-ml-1.5 size-[60px] rounded-[16px] object-cover" />}
        <span className="line-clamp-3 max-w-[68px] text-balance break-keep wrap-anywhere text-[13px] font-semibold leading-[18px]">{label}</span>
      </button>
    </li>
  );
}

/** 무대 아래의 옷 목록. 누르면 바로 입고, 다시 누르거나 "안 입은 모습"을 누르면 벗는다. */
export function ClothesStrip({ clothes, emptyText, wornProductId, onTryOn }: ClothesStripProps) {
  return (
    <section aria-label="입혀볼 옷" className="min-w-0">
      {/* 넘치면 옆으로 넘기고, 남으면 가운데에 둔다. */}
      <ul className="mx-auto flex w-fit max-w-full gap-2 overflow-x-auto p-1 [scrollbar-width:none]">
        {clothes === "loading" && Array.from({ length: 5 }, (_, index) => (
          <li key={index} aria-hidden className="skeleton-shimmer h-[76px] w-[150px] shrink-0 rounded-[22px]" />
        ))}
        {clothes.length === 0 && <li className="flex h-[76px] items-center px-3 text-[14px] text-foreground-muted">{emptyText}</li>}
        {clothes !== "loading" && clothes.map(({ productId, name, brand, imageUrl }) => (
          <Look key={productId} photo={imageUrl} label={shortName(name, brand)} title={name.replaceAll("\n", " ")}
            isOn={productId === wornProductId} onPick={() => onTryOn(productId)} />
        ))}
        <Look label="안 입은 모습" isOn={wornProductId === null} onPick={() => wearProduct(null)} />
      </ul>
    </section>
  );
}
