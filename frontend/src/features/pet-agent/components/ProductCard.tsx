"use client";

import Link from "next/link";
import type { CatalogProduct, EvaluatedProduct } from "../types";

interface HomeProductCardProps {
  product: CatalogProduct;
  onAction: (productId: string) => void;
}

export function HomeProductCard({ product, onAction }: HomeProductCardProps) {
  return (
    <article className="shadow-pawfit relative flex min-h-[280px] flex-col rounded-[20px] bg-white/55 p-[12px] backdrop-blur-[14px]">
      <div className="flex h-[128px] w-full shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-white">
        <img
          src={product.imageUrl}
          alt={product.name.replaceAll("\n", " ")}
          className={`size-full rounded-[14px] ${
            product.imageFit === "contain" ? "object-contain" : "object-cover"
          }`}
        />
      </div>

      <h4 className="mt-[12px] min-h-[40px] whitespace-pre-line px-[4px] text-[15px] font-bold leading-[20px] text-foreground">
        <Link href={`/products/${product.productId}`} className="after:absolute after:inset-0 after:rounded-[20px] hover:underline">
          {product.name}
        </Link>
      </h4>
      <p className="mt-[4px] px-[4px] text-[14px] leading-[22px] text-foreground">
        {product.price !== null
          ? `${product.price.toLocaleString("ko-KR")}원`
          : "가격 확인 필요"}
      </p>

      <button
        type="button"
        onClick={() => onAction(product.productId)}
        className="relative mt-auto h-[38px] w-full shrink-0 rounded-[18px] bg-white/75 text-[13px] font-bold text-brand transition hover:bg-white"
      >
        {product.actionLabel}
      </button>
    </article>
  );
}

interface ProductCardProps {
  item: EvaluatedProduct;
  onTogglePin: (productId: string) => void;
  onDismissMismatch?: (productId: string) => void;
}

export function ProductCard({
  item,
  onTogglePin,
  onDismissMismatch,
}: ProductCardProps) {
  const { product, bucket, reasons, conflictReasons, isPinned, isSafetyConflict } = item;

  const badgeClass =
    bucket === "recommended"
      ? "bg-safe-soft text-safe"
      : bucket === "needs_check"
        ? "bg-warn-soft text-warn"
        : "bg-danger-soft text-danger";

  const badgeText =
    bucket === "recommended"
      ? product.recommendedSizeLabel
        ? `추천 · ${product.recommendedSizeLabel}`
        : "추천 후보"
      : bucket === "needs_check"
        ? "확인 필요"
        : isSafetyConflict
          ? "안전 제외"
          : "제외";

  return (
    <article
      className={`shadow-pawfit relative flex flex-col justify-between rounded-[20px] p-[12px] backdrop-blur-[14px] ${
        bucket === "excluded" ? "bg-white/35 opacity-85" : "bg-white/60"
      }`}
    >
      <div>
        <div className="relative h-[128px] w-full overflow-hidden rounded-[14px] bg-white">
          <img
            src={product.imageUrl}
            alt={product.name.replaceAll("\n", " ")}
            className={`size-full rounded-[14px] ${
              product.imageFit === "contain" ? "object-contain" : "object-cover"
            }`}
          />
          <span
            className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}
          >
            {badgeText}
          </span>
          {product.alreadyPurchased && (
            <span className="absolute right-2 top-2 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold text-brand">
              기구매
            </span>
          )}
        </div>

        <h4 className="mt-2.5 whitespace-pre-line px-1 text-[14px] font-bold leading-[19px] text-foreground">
          <Link href={`/products/${product.productId}`} className="after:absolute after:inset-0 after:rounded-[20px] hover:underline">
            {product.name}
          </Link>
        </h4>
        <p className="mt-0.5 px-1 text-[13px] text-foreground-muted">
          {product.price !== null
            ? `${product.price.toLocaleString("ko-KR")}원`
            : "가격 확인 필요"}
        </p>

        <ul className="mt-1.5 space-y-0.5 px-1 text-[11px] leading-snug text-foreground-muted">
          {[...conflictReasons, ...reasons].slice(0, 2).map((reason) => (
            <li key={reason}>• {reason}</li>
          ))}
        </ul>

        <p className="mt-2 rounded-[10px] bg-surface-muted/80 px-2 py-1 text-[10px] text-foreground-muted">
          {product.review.sampleCount < 3 || !product.review.summary
            ? `후기 표본 ${product.review.sampleCount}건 · 요약 생략`
            : `후기 ${product.review.sampleCount}건 · ${product.review.summary}`}
        </p>
      </div>

      <div className="relative mt-2.5 flex gap-1.5">
        <button
          type="button"
          onClick={() => onTogglePin(product.productId)}
          className={`h-[36px] flex-1 rounded-[18px] text-[12px] font-bold transition ${
            isPinned
              ? "bg-brand text-white hover:bg-brand-hover"
              : "bg-white/80 text-brand hover:bg-white"
          }`}
        >
          {isPinned ? "고정됨" : "고정하기"}
        </button>
        {onDismissMismatch && (
          <button
            type="button"
            onClick={() => onDismissMismatch(product.productId)}
            className="h-[36px] rounded-[18px] bg-danger-soft px-3 text-[11px] font-bold text-danger hover:opacity-90"
          >
            빼기
          </button>
        )}
      </div>
    </article>
  );
}
