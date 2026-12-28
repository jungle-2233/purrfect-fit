import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import type { HomeProduct } from "../types";

interface ClothesStripProps {
  clothes: HomeProduct[] | "loading";
  emptyText: string;
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
}

/** 무대 아래에 놓는 옷 목록. 누르면 바로 입고, 다시 누르면 벗는다. */
export function ClothesStrip({ clothes, emptyText, wornProductId, onTryOn }: ClothesStripProps) {
  return (
    <section aria-label="입혀볼 옷" className="min-w-0">
      <ul className="flex gap-2 overflow-x-auto p-1 [scrollbar-width:thin]">
        {clothes === "loading" && Array.from({ length: 5 }, (_, index) => (
          <li key={index} aria-hidden className="skeleton-shimmer h-[76px] w-[210px] shrink-0 rounded-[22px]" />
        ))}
        {clothes.length === 0 && <li className="flex h-[76px] items-center px-3 text-[14px] text-foreground-muted">{emptyText}</li>}
        {clothes !== "loading" && clothes.map(({ productId, name, imageUrl, check }) => {
          const isWorn = productId === wornProductId;
          return (
            <li key={productId} className="shrink-0">
              <button
                type="button"
                aria-pressed={isWorn}
                onClick={() => onTryOn(productId)}
                className={`flex h-[76px] items-center gap-3 rounded-[22px] py-2 pl-2 pr-4 text-left text-foreground transition ${
                  isWorn ? "bg-white ring-2 ring-brand" : "bg-white/60 hover:bg-white"
                }`}
              >
                <AssetImage src={imageUrl} alt="" loading="eager" className="size-[60px] rounded-[16px] object-cover" />
                <span className="flex flex-col gap-0.5">
                  <span className="line-clamp-2 max-w-[180px] whitespace-pre-line text-[13px] font-bold leading-[17px]">{name}</span>
                  <span className="text-[12px] font-bold text-foreground-muted">
                    {isWorn ? "벗기기" : "입혀보기"}
                    {check && <span className="font-medium text-warn"> · {check}</span>}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        <li className="shrink-0">
          <Link
            href="/products"
            className="flex h-[76px] items-center rounded-[22px] px-3 text-[14px] font-bold text-brand underline decoration-brand/35 underline-offset-4 hover:bg-white/60"
          >
            전체 보기
          </Link>
        </li>
      </ul>
    </section>
  );
}
