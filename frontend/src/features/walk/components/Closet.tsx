import { AssetImage } from "@/components/AssetImage";
import { useWorn, wearProduct } from "@/entities/product/wornProduct";
import type { BoughtCloth } from "../closet";
import { useCloset } from "../hooks/useCloset";
import { letGo } from "./parts";

const tile = "flex h-full w-[84px] shrink-0 snap-start flex-col gap-1 rounded-2xl p-1.5 text-left transition hover:bg-surface-muted aria-pressed:bg-brand-soft aria-pressed:ring-2 aria-pressed:ring-brand aria-pressed:ring-inset disabled:opacity-60 disabled:hover:bg-transparent lg:w-full";

/** 들판에서 샀던 옷을 골라 입힌다. 누르면 바로 갈아입어서, 펼쳐 둔 채 강아지를 보며 고른다. */
export function Closet() {
  const closet = useCloset();
  const worn = useWorn();
  const isOn = ({ productId, color, sizeLabel }: BoughtCloth) => worn?.productId === productId && worn.color === color && worn.sizeLabel === sizeLabel;

  return (
    <>
      {closet === null ? <div role="status" aria-label="샀던 옷을 불러오는 중" className="skeleton-shimmer h-[110px] rounded-2xl" />
        : closet === "failed" ? <p role="alert" className="text-foreground-muted">샀던 옷을 불러오지 못했어요. 접었다가 다시 펼쳐 주세요.</p>
        : closet.clothes.length === 0 && !worn ? (
          <p className="text-foreground-muted">
            {closet.isPartial ? "입힐 수 있는 옷인지 확인하지 못했어요. 잠시 뒤에 다시 펼쳐 주세요." : "샀던 옷 중에 입힐 수 있는 옷이 아직 없어요."}{" "}
            <a href="/products" target="_blank" rel="noopener" className="font-bold text-brand underline underline-offset-4">옷 보러 가기<span className="sr-only"> (새 창)</span></a>
          </p>
        ) : (
          <ul className="-m-1.5 flex snap-x gap-1 overflow-x-auto overscroll-contain [scrollbar-width:thin] lg:grid lg:grid-cols-3 lg:overflow-visible">
            <li>
              <button type="button" aria-pressed={worn === null} className={tile} onClick={(event) => { letGo(event); wearProduct(null); }}>
                <span aria-hidden className="grid h-14 w-full place-items-center rounded-xl bg-surface-muted text-[13px] font-bold text-foreground-muted">옷 없이</span>
                <strong className="text-[13px] leading-[1.35]">벗기</strong>
              </button>
            </li>
            {closet.clothes.map((cloth) => (
              <li key={`${cloth.productId}/${cloth.option}`}>
                <button type="button" title={cloth.name} aria-pressed={isOn(cloth)} disabled={cloth.isMaking} className={tile}
                  onClick={(event) => { letGo(event); if (!isOn(cloth)) wearProduct(cloth.productId, cloth); }}>
                  <AssetImage src={cloth.imageUrl} alt="" loading="eager" className="h-14 w-full rounded-xl bg-surface-muted object-cover" />
                  <strong className="line-clamp-2 text-[13px] leading-[1.35] break-keep wrap-anywhere lg:line-clamp-1">{cloth.name}</strong>
                  <span className="line-clamp-1 text-[12px] leading-[1.35] text-foreground-muted">{cloth.isMaking ? "3D 준비 중" : cloth.option}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      {closet !== null && closet !== "failed" && closet.clothes.length > 0 && closet.isPartial && <p className="mt-3 text-[13px] text-foreground-muted">확인하지 못한 옷이 있어요. 접었다가 다시 펼쳐 주세요.</p>}
    </>
  );
}
