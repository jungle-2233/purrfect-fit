import { AssetImage } from "@/components/AssetImage";
import { shortName } from "../homeProducts";
import { useSideScroll } from "../hooks/useSideScroll";
import type { HomeProduct } from "../types";

interface ClothesStripProps {
  clothes: HomeProduct[] | "loading";
  emptyText: string;
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
  /** 마우스를 올렸을 때. 누르기 전에 그 옷부터 만들게 한다 */
  onAim: (productId: string) => void;
}

interface LookProps {
  photo: string;
  label: string;
  /** 마우스를 올리면 보이는 전체 이름 */
  title: string;
  isOn: boolean;
  onPick: () => void;
  onAim: () => void;
}

const FIVE = "lg:w-[calc((100%-32px)/5)]"; // 넓은 화면에서는 사이 간격 8px 네 개를 빼고 다섯 벌이 꼭 맞는다

function Look({ photo, label, title, isOn, onPick, onAim }: LookProps) {
  return (
    <li className={`shrink-0 snap-start first:ml-auto last:mr-auto ${FIVE}`}>
      <button
        type="button"
        aria-pressed={isOn}
        title={title}
        onClick={onPick}
        onPointerEnter={onAim}
        className={`flex h-[76px] items-center gap-2.5 rounded-[22px] px-3.5 text-left lg:w-full lg:gap-2 lg:px-2.5 text-foreground transition ${
          isOn ? "bg-white/80 ring-2 ring-brand" : "bg-white/45 hover:bg-white/80"
        }`}
      >
        <AssetImage src={photo} alt="" loading="eager" className="-ml-1.5 size-[60px] shrink-0 rounded-[16px] object-cover lg:-ml-0.5 lg:size-12" />
        <span className="line-clamp-3 max-w-[68px] text-balance break-keep wrap-anywhere text-[13px] font-semibold leading-[18px]">{label}</span>
      </button>
    </li>
  );
}

function Arrow({ isNext, onGo }: { isNext?: boolean; onGo: () => void }) {
  return (
    <button
      type="button"
      aria-label={isNext ? "다음 옷 보기" : "이전 옷 보기"}
      onClick={onGo}
      className={`shadow-pawfit-sm absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/60 text-brand backdrop-blur-sm transition hover:bg-white/90 ${isNext ? "right-0 lg:-right-14" : "left-0 lg:-left-14"}`}
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={isNext ? "m9 5 7 7-7 7" : "m15 5-7 7 7 7"} />
      </svg>
    </button>
  );
}

/** 무대 아래의 옷 목록. 누르면 바로 입고, 다시 누르면 벗는다. */
export function ClothesStrip({ clothes, emptyText, wornProductId, onTryOn, onAim }: ClothesStripProps) {
  const { listRef, canGo, go } = useSideScroll(clothes === "loading" ? 0 : clothes.length);

  return (
    <section aria-label="입혀볼 옷" className="relative mx-auto min-w-0 max-w-[760px]">
      {/* 폭은 아래 입력칸과 같다. 넘치면 화살표나 손으로 넘긴다. 넓은 화면은 화살표가 바깥에 있고, 좁은 화면은 화살표가 겹치는 끝을 흐리게 한다. */}
      <ul
        ref={listRef}
        className={`mx-auto flex w-fit max-w-full lg:w-full snap-x scroll-px-14 gap-2 lg:scroll-px-1 overflow-x-auto scroll-smooth p-1 [scrollbar-width:none] motion-reduce:scroll-auto ${
          canGo.back ? "max-lg:mask-l-from-[calc(100%-84px)] max-lg:mask-l-to-[calc(100%-40px)]" : ""} ${
          canGo.next ? "max-lg:mask-r-from-[calc(100%-84px)] max-lg:mask-r-to-[calc(100%-40px)]" : ""}`}
      >
        {clothes === "loading" && Array.from({ length: 5 }, (_, index) => (
          <li key={index} aria-hidden className={`skeleton-shimmer h-[76px] w-[150px] shrink-0 rounded-[22px] ${FIVE}`} />
        ))}
        {clothes.length === 0 && <li className="mx-auto flex h-[76px] items-center px-3 text-[14px] text-foreground-muted">{emptyText}</li>}
        {clothes !== "loading" && clothes.map(({ productId, name, brand, imageUrl }) => (
          <Look key={productId} photo={imageUrl} label={shortName(name, brand)} title={name.replaceAll("\n", " ")}
            isOn={productId === wornProductId} onPick={() => onTryOn(productId)} onAim={() => onAim(productId)} />
        ))}
      </ul>
      {canGo.back && <Arrow onGo={() => go(-1)} />}
      {canGo.next && <Arrow isNext onGo={() => go(1)} />}
    </section>
  );
}
