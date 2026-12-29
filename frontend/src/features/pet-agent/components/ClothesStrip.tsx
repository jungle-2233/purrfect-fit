import { AssetImage } from "@/components/AssetImage";
import { shortName } from "../homeProducts";
import { useSideScroll } from "../hooks/useSideScroll";
import type { HomeProduct } from "../types";

interface ClothesStripProps {
  clothes: HomeProduct[] | "loading";
  emptyText: string;
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
  onTakeOff: () => void;
}

interface LookProps {
  /** 상품 사진. 없으면 글자만 보여 준다 */
  photo?: string;
  /** 처음에는 안 보이는 칸이면 가까이 넘겼을 때 사진을 받는다 */
  isFar?: boolean;
  label: string;
  /** 마우스를 올리면 보이는 전체 이름 */
  title?: string;
  isOn: boolean;
  onPick: () => void;
}

const FIRST_SEEN = 8; // 넓은 화면에서 처음에 보이는 옷 수

function Look({ photo, isFar, label, title, isOn, onPick }: LookProps) {
  return (
    <li className="shrink-0 snap-start">
      <button
        type="button"
        aria-pressed={isOn}
        title={title}
        onClick={onPick}
        className={`flex h-[76px] items-center gap-2.5 rounded-[22px] px-3.5 text-left text-foreground transition ${
          isOn ? "bg-white ring-2 ring-brand" : "bg-white/45 hover:bg-white/80"
        }`}
      >
        {photo && <AssetImage src={photo} alt="" loading={isFar ? "lazy" : "eager"} className="-ml-1.5 size-[60px] rounded-[16px] object-cover" />}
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
      className={`shadow-pawfit-sm absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white text-brand transition hover:bg-brand-soft ${isNext ? "right-0" : "left-0"}`}
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={isNext ? "m9 5 7 7-7 7" : "m15 5-7 7 7 7"} />
      </svg>
    </button>
  );
}

/** 무대 아래의 옷 목록. 누르면 바로 입고, 다시 누르거나 "안 입은 모습"을 누르면 벗는다. */
export function ClothesStrip({ clothes, emptyText, wornProductId, onTryOn, onTakeOff }: ClothesStripProps) {
  const { listRef, canGo, go } = useSideScroll(clothes === "loading" ? 0 : clothes.length);

  return (
    <section aria-label="입혀볼 옷" className="relative min-w-0">
      {/* 넘치면 화살표나 손으로 옆으로 넘기고, 남으면 가운데에 둔다. 더 있는 쪽은 끝을 흐리게 해서 화살표와 겹쳐 보이지 않게 한다. */}
      <ul
        ref={listRef}
        className={`mx-auto flex w-fit max-w-full snap-x scroll-px-14 gap-2 overflow-x-auto scroll-smooth p-1 [scrollbar-width:none] motion-reduce:scroll-auto ${
          canGo.back ? "mask-l-from-[calc(100%-84px)] mask-l-to-[calc(100%-40px)]" : ""} ${
          canGo.next ? "mask-r-from-[calc(100%-84px)] mask-r-to-[calc(100%-40px)]" : ""}`}
      >
        {/* 옷이 많아지면 맨 끝까지 넘기기 어려워 앞에 둔다. */}
        <Look label="안 입은 모습" isOn={wornProductId === null} onPick={onTakeOff} />
        {clothes === "loading" && Array.from({ length: 5 }, (_, index) => (
          <li key={index} aria-hidden className="skeleton-shimmer h-[76px] w-[150px] shrink-0 rounded-[22px]" />
        ))}
        {clothes.length === 0 && <li className="flex h-[76px] items-center px-3 text-[14px] text-foreground-muted">{emptyText}</li>}
        {clothes !== "loading" && clothes.map(({ productId, name, brand, imageUrl }, index) => (
          <Look key={productId} photo={imageUrl} isFar={index >= FIRST_SEEN} label={shortName(name, brand)} title={name.replaceAll("\n", " ")}
            isOn={productId === wornProductId} onPick={() => onTryOn(productId)} />
        ))}
      </ul>
      {canGo.back && <Arrow onGo={() => go(-1)} />}
      {canGo.next && <Arrow isNext onGo={() => go(1)} />}
    </section>
  );
}
