import { useEffect, useRef, type MouseEvent } from "react";
import { AssetImage } from "@/components/AssetImage";
import { useWorn, wearProduct } from "@/entities/product/wornProduct";
import type { BoughtCloth } from "../closet";
import { useCloset } from "../hooks/useCloset";

const tile = "flex h-full w-[84px] shrink-0 snap-start flex-col gap-1 rounded-2xl p-1.5 text-left transition hover:bg-surface-muted aria-pressed:bg-brand-soft aria-pressed:ring-2 aria-pressed:ring-brand aria-pressed:ring-inset disabled:opacity-60 disabled:hover:bg-transparent";

/** 마우스로 눌렀으면 초점을 거둔다. 그래야 이어서 치는 엔터가 채팅을 연다. */
function letGo({ currentTarget, detail }: MouseEvent<HTMLButtonElement>) {
  if (detail) currentTarget.blur();
}

/** 들판에서 샀던 옷을 골라 입히는 칸. 누르면 바로 갈아입고, 칸은 닫을 때까지 떠 있어서 강아지를 보며 고른다. */
export function ClosetTray({ dogName, onClose }: { dogName: string; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const closet = useCloset();
  const worn = useWorn();
  const isOn = ({ productId, color, sizeLabel }: BoughtCloth) => worn?.productId === productId && worn.color === color && worn.sizeLabel === sizeLabel;

  useEffect(() => {
    const before = document.activeElement;
    ref.current?.focus({ preventScroll: true });
    return () => { if (before instanceof HTMLElement && before !== document.body) before.focus({ preventScroll: true }); };
  }, []);

  return (
    <section ref={ref} tabIndex={-1} data-closet data-over-field aria-label={`${dogName}에게 입힐 옷 고르기`}
      onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}
      className="fixed inset-x-0 bottom-0 z-30 rounded-t-[24px] bg-white px-4 pt-1 pb-[max(12px,env(safe-area-inset-bottom))] text-foreground shadow-2xl outline-none in-data-typing:hidden lg:right-6 lg:bottom-6 lg:left-[408px] lg:max-w-[560px] lg:rounded-[24px] lg:pb-3">
      <div className="flex items-center justify-between">
        <h2 className="text-[16px] font-bold">샀던 옷</h2>
        <button type="button" onClick={onClose} aria-label="닫기" className="-mr-2 grid size-11 place-items-center rounded-full text-[24px] leading-none text-foreground-muted hover:bg-surface-muted">×</button>
      </div>
      {closet === null ? <div role="status" aria-label="샀던 옷을 불러오는 중" className="skeleton-shimmer h-[110px] rounded-2xl" />
        : closet === "failed" ? <p role="alert" className="py-4 text-[15px] leading-[1.5] text-foreground-muted">샀던 옷을 불러오지 못했어요. 닫았다가 다시 열어 주세요.</p>
        : closet.clothes.length === 0 && !worn ? (
          <p className="py-4 text-[15px] leading-[1.5] text-foreground-muted">
            {closet.isPartial ? "입힐 수 있는 옷인지 확인하지 못했어요. 잠시 뒤에 다시 열어 주세요." : "샀던 옷 중에 입힐 수 있는 옷이 아직 없어요."}{" "}
            <a href="/products" target="_blank" rel="noopener" className="font-bold text-brand underline underline-offset-4">옷 보러 가기<span className="sr-only"> (새 창)</span></a>
          </p>
        ) : (
          <ul className="-mx-1 flex snap-x gap-1.5 overflow-x-auto overscroll-contain px-1 pb-1 [scrollbar-width:thin]">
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
      {closet !== null && closet !== "failed" && closet.clothes.length > 0 && closet.isPartial && <p className="mt-1 text-[13px] text-foreground-muted">확인하지 못한 옷이 있어요. 닫았다가 다시 열어 주세요.</p>}
    </section>
  );
}
