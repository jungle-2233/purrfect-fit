"use client";

import { useState } from "react";
import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { getHomeProductMeta } from "../homeData";
import type { Product } from "../types";

export interface HomeProductCardProps {
  product: Product;
  personalized?: boolean;
  rank?: number;
  reason?: string;
  tone?: "safe" | "neutral";
  action?: "quick_buy" | "try_on" | "buy_detail";
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill={filled ? "#9c3d35" : "none"}
      stroke={filled ? "#9c3d35" : "#8b7e76"}
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  );
}

export function HomeProductCard({
  product,
  personalized = false,
  rank,
  reason,
  tone = "safe",
  action,
}: HomeProductCardProps) {
  const [liked, setLiked] = useState(false);
  const [addedNotice, setAddedNotice] = useState(false);
  const { unit, reviewCount } = getHomeProductMeta(product);

  const imgBoxCls = personalized
    ? "bg-white border-[#efe4da]"
    : "bg-[#f7f6f5] border-[#f0ece9]";
  const imgPadCls = product.imageFit === "contain" ? "p-3" : "";

  const handleQuickBuy = () => {
    setAddedNotice(true);
    window.setTimeout(() => setAddedNotice(false), 1800);
  };

  return (
    <article className="group flex flex-col justify-between">
      <Link href={`/products/${product.productId}`} className="block">
        <div
          className={`relative aspect-square w-full overflow-hidden rounded-[8px] border ${imgBoxCls} ${imgPadCls}`}
        >
          <AssetImage
            src={product.imageUrl}
            alt={product.name}
            className={`size-full transition duration-300 group-hover:scale-[1.03] ${
              product.imageFit === "contain" ? "object-contain" : "object-cover"
            }`}
          />
          {rank !== undefined && (
            <span className="absolute left-0 top-0 flex size-[26px] items-center justify-center rounded-br-[8px] bg-[#221915] text-[12px] font-black tabular-nums text-white">
              {rank}
            </span>
          )}
          <button
            type="button"
            aria-label={liked ? "관심 상품 해제" : "관심 상품 담기"}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setLiked((prev) => !prev);
            }}
            className={`absolute bottom-2.5 right-2.5 flex size-[32px] items-center justify-center rounded-full bg-white/95 shadow-sm transition hover:scale-105 ${
              liked ? "opacity-100" : "opacity-80 group-hover:opacity-100"
            }`}
          >
            <HeartIcon filled={liked} />
          </button>
        </div>

        <div className="pt-3">
          <p className="text-[12px] font-semibold text-[#786b63]">{product.brand}</p>
          <h3 className="mt-0.5 line-clamp-2 text-[14px] font-medium leading-[1.4] text-[#1f1917] group-hover:underline">
            {product.name}
          </h3>
          <p className="mt-1.5 text-[17px] font-black tracking-[-0.02em] text-[#1f1917]">
            {product.price}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#8b7e76]">
            <span>{unit}</span>
            {reviewCount !== null && <span>· 후기 {reviewCount}</span>}
          </div>
          {reason && (
            <p
              className={`mt-2 inline-flex items-center gap-1 rounded-[4px] px-2 py-1 text-[11.5px] font-bold ${
                tone === "safe"
                  ? "bg-safe-soft text-safe"
                  : "bg-[#efe7e0] text-foreground-muted"
              }`}
            >
              <span>{tone === "safe" ? "✓" : "·"}</span>
              {reason}
            </p>
          )}
        </div>
      </Link>

      {action === "quick_buy" && (
        <div className="mt-3">
          <button
            type="button"
            onClick={handleQuickBuy}
            className="w-full rounded-[6px] bg-brand py-2 text-[13px] font-bold text-white transition hover:bg-brand-hover"
          >
            {addedNotice ? "담기 완료 (예시)" : "구매하기"}
          </button>
        </div>
      )}

      {action === "try_on" && (
        <div className="mt-3">
          <Link
            href="/pet-agent"
            className="block w-full rounded-[6px] border border-[#d9c7b8] bg-[#f2e5d9] py-2 text-center text-[13px] font-bold text-brand transition hover:bg-[#e8d5c4]"
          >
            입혀보기
          </Link>
        </div>
      )}

      {action === "buy_detail" && (
        <div className="mt-3">
          <Link
            href={`/products/${product.productId}`}
            className="block w-full rounded-[6px] bg-brand py-2 text-center text-[13px] font-bold text-white transition hover:bg-brand-hover"
          >
            구매하기
          </Link>
        </div>
      )}
    </article>
  );
}
