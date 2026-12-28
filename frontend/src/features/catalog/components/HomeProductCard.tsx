"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AssetImage } from "@/components/AssetImage";
import { useQuickAdd } from "@/entities/cart/useQuickAdd";
import { getHomeProductMeta } from "../homeData";
import { useReviewCount } from "../hooks/useReviewCount";
import { HeartIcon } from "@/components/HeartIcon";
import { useWishlist } from "@/entities/product/useWishlist";
import { wearProduct } from "@/entities/product/wornProduct";
import type { Product } from "../types";

export interface HomeProductCardProps {
  product: Pick<Product, "productId" | "name" | "brand" | "imageUrl" | "imageFit" | "price">
    & Partial<Pick<Product, "option" | "selected" | "unitPrice">>;
  personalized?: boolean;
  rank?: number;
  reason?: string;
  tone?: "safe" | "neutral";
  action?: "quick_buy" | "try_on" | "buy_detail";
  recommendation?: { petId: string; sizeId?: string | null; sizeLabel?: string | null };
}

function BagIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 22 22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.58333 7.33333H17.4167L18.3333 18.3333H3.66667L4.58333 7.33333Z" />
      <path d="M8.25 8.25V5.5C8.25 4.77065 8.53973 4.07118 9.05546 3.55546C9.57118 3.03973 10.2707 2.75 11 2.75C11.7293 2.75 12.4288 3.03973 12.9445 3.55546C13.4603 4.07118 13.75 4.77065 13.75 5.5V8.25" />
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
  recommendation,
}: HomeProductCardProps) {
  const { liked, toggle } = useWishlist(product.productId);
  const { add, error, ready, pending } = useQuickAdd(product.productId, product.selected ?? "");
  const [addedNotice, setAddedNotice] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);
  const { unit } = getHomeProductMeta(product);
  const reviewCount = useReviewCount(product.productId);

  const imgBoxCls = personalized
    ? "bg-white border-[#efe4da]"
    : "bg-[#f7f6f5] border-[#f0ece9]";
  const imgPadCls = product.imageFit === "contain" ? "p-3" : "";
  const canAdd = ready && typeof product.unitPrice === "number";
  const productPath = `/products/${product.productId}`;
  const detailParams = new URLSearchParams();
  if (recommendation) {
    detailParams.set("petId", recommendation.petId);
    if (recommendation.sizeId) detailParams.set("sizeId", recommendation.sizeId);
  }
  const detailHref = recommendation ? `${productPath}?${detailParams}` : productPath;

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const handleAddToCart = async () => {
    window.clearTimeout(timerRef.current);
    if (!canAdd) return;
    setAddedNotice(false);
    if (!(await add())) return;
    setAddedNotice(true);
    timerRef.current = window.setTimeout(() => setAddedNotice(false), 2000);
  };

  return (
    <article className="group flex flex-col justify-between">
      <Link href={detailHref} className="block">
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
              toggle();
            }}
            className={`absolute bottom-2.5 right-2.5 flex size-[32px] items-center justify-center rounded-full bg-white/95 shadow-sm transition hover:scale-105 ${
              liked ? "opacity-100" : "opacity-80 group-hover:opacity-100"
            }`}
          >
            <HeartIcon filled={liked} />
          </button>
        </div>

        <div className="pt-3">
          {!personalized && (
            <p className="text-[12px] font-semibold text-[#786b63]">{product.brand}</p>
          )}
          <h3
            className={`line-clamp-2 text-[14px] font-medium leading-[1.4] text-[#1f1917] group-hover:underline ${
              personalized ? "" : "mt-0.5"
            }`}
          >
            {product.name}
          </h3>
          <p className="mt-1.5 text-[17px] font-black tracking-[-0.02em] text-[#1f1917]">
            {product.price}
          </p>
          {!personalized && (
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#8b7e76]">
              <span>{unit}</span>
              {!!reviewCount && <span>· 후기 {reviewCount}</span>}
            </div>
          )}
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
            disabled={!canAdd}
            aria-busy={pending}
            onClick={handleAddToCart}
            className="flex w-full items-center justify-center gap-1.5 rounded-[6px] bg-brand py-2 text-[13px] font-bold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <BagIcon />
            <span>{addedNotice ? "장바구니에 담았어요" : "장바구니 담기"}</span>
          </button>
          {error && <p role="alert" className="mt-1 text-[11px] text-danger">
            {error} <Link className="underline" href={detailHref}>상품 상세 보기</Link>
          </p>}
        </div>
      )}

      {action === "try_on" && (
        <div className="mt-3">
          <Link
            href="/pet-agent"
            onClick={() => wearProduct(product.productId)}
            className="block w-full rounded-[6px] border border-[#d9c7b8] bg-[#f2e5d9] py-2 text-center text-[13px] font-bold text-brand transition hover:bg-[#e8d5c4]"
          >
            입혀보기
          </Link>
        </div>
      )}

      {action === "buy_detail" && (
        <div className="mt-3">
          <Link
            href={detailHref}
            className="block w-full rounded-[6px] bg-brand py-2 text-center text-[13px] font-bold text-white transition hover:bg-brand-hover"
          >
            {recommendation?.sizeLabel
              ? `${recommendation.sizeLabel} 옵션 보기`
              : recommendation ? "원료 확인하기" : "구매하기"}
          </Link>
        </div>
      )}
    </article>
  );
}
