"use client";

import Link, { type LinkProps } from "next/link";
import { useState, type ReactNode } from "react";
import { AssetImage } from "@/components/AssetImage";
import { BUCKET_PHOTO, CARD_PHOTO } from "../closetLayout";
import { ClothingDialog } from "./ClothingDialog";
import type { CatalogProduct, EvaluatedProduct, HomeProduct } from "../../types";

export const CARD_HIT_AREA = "after:absolute after:inset-0 after:rounded-[20px] hover:underline";

/** 긴 상품명은 두 줄까지만 보여 준다. 다 보여 주면 카드마다 높이가 달라져 아랫줄 버튼이 잘린다. */
function CardName({ name }: { name: string }) {
  return <span className="line-clamp-2 whitespace-pre-line">{name}</span>;
}

function ProductTitle({ product }: { product: Pick<CatalogProduct, "productId" | "name" | "category"> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {product.category === "clothes" ? (
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
          className={CARD_HIT_AREA + " block text-left"}><CardName name={product.name} /></button>
      ) : (
        <Link href={`/products/${product.productId}`} className={CARD_HIT_AREA}><CardName name={product.name} /></Link>
      )}
      {open && <ClothingDialog key={product.productId} id={product.productId} close={() => setOpen(false)} />}
    </>
  );
}

// 카드 사진은 가운데를 기준으로 잘린다. 상품이 위나 아래로 치우쳐 잘리는 사진만 따로 맞춘다.
const PHOTO_POSITION: Record<string, string> = {
  "3267bcac-9b4f-43aa-82ce-c3ee471591be": "object-bottom",
  "bc749f0d-e842-43b0-8378-7ebb9247f453": "object-[50%_25%]",
  "49b72151-c7ec-4a46-9dcb-91ebe2d3dcdf": "object-[50%_25%]",
};

interface DisplayCardProps {
  product: Pick<CatalogProduct, "productId" | "name" | "price" | "imageUrl" | "imageFit" | "actionLabel">;
  title: ReactNode;
  /** 사기 전에 확인할 것. 가격 옆에 보여 준다. */
  check?: string | null;
  isWorn: boolean;
  onAction: () => void;
  detailHref?: LinkProps["href"];
  children?: ReactNode;
}

export function HomeProductCard({ product, ...actions }: Pick<DisplayCardProps, "isWorn" | "onAction"> & { product: HomeProduct }) {
  return (
    <DisplayCard product={product} title={<ProductTitle product={product} />} check={product.check} {...actions} />
  );
}

export function DisplayCard({ product, title, check, isWorn, onAction, detailHref, children }: DisplayCardProps) {
  return (
    <article className="relative flex min-h-(--card-height) min-w-0 flex-col rounded-[20px] border border-surface-border bg-[#fdfaf7] p-[11px] max-sm:p-[8px] shadow-[0_3px_9px_rgba(92,61,38,0.1)]">
      <div className={`flex w-full shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-white ${CARD_PHOTO}`}>
        <AssetImage
          src={product.imageUrl}
          loading="eager"
          alt={product.name.replaceAll("\n", " ")}
          className={`size-full rounded-[14px] ${
            product.imageFit === "contain" ? "object-contain" : "object-cover"
          } ${PHOTO_POSITION[product.productId] ?? ""}`}
        />
      </div>

      <h4 className="mt-[8px] min-h-[40px] whitespace-pre-line wrap-anywhere px-[4px] text-[15px] font-bold leading-[20px] text-foreground max-sm:break-keep max-sm:text-[14px]">
        {title}
      </h4>
      <div className="mt-[2px] flex flex-wrap justify-between gap-x-[6px] px-[4px] text-[14px] leading-[22px] text-foreground max-lg:mb-[6px]">
        <p>
          {product.price !== null
            ? `${product.price.toLocaleString("ko-KR")}원`
            : "가격 확인 필요"}
        </p>
        {check && <p className="text-xs leading-[22px] text-warn">{check}</p>}
      </div>

      {children}
      {detailHref ? (
        <Link href={detailHref} className="relative mt-auto flex h-[38px] w-full items-center justify-center rounded-[18px] bg-[#f5ece4] text-[13px] font-bold text-brand transition hover:bg-brand-soft">
          상세 보기
        </Link>
      ) : <button
        type="button"
        onClick={onAction}
        className={`relative mt-auto h-[38px] w-full shrink-0 rounded-[18px] text-[13px] font-bold transition ${
          isWorn ? "bg-brand text-white hover:bg-brand-hover" : "bg-[#f5ece4] text-brand hover:bg-brand-soft"
        }`}
      >
        {isWorn ? "벗기기" : product.actionLabel}
      </button>}
    </article>
  );
}

interface ProductCardProps {
  item: EvaluatedProduct;
  onTogglePin: (productId: string) => void;
  onDismissMismatch?: (productId: string) => void;
  /** 고정한 상품의 버튼 글자 */
  pinnedLabel?: string;
}

export function ProductCard({
  item,
  onTogglePin,
  onDismissMismatch,
  pinnedLabel = "고정됨",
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
      className={`relative flex flex-col justify-between rounded-[20px] border border-surface-border bg-[#fdfaf7] p-[11px] max-sm:p-[8px] shadow-[0_3px_9px_rgba(92,61,38,0.1)] ${
        bucket === "excluded" ? "opacity-75" : ""
      }`}
    >
      <div>
        <div className={`relative w-full overflow-hidden rounded-[14px] bg-white ${BUCKET_PHOTO}`}>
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
          <ProductTitle product={product} />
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
              : "bg-[#f5ece4] text-brand hover:bg-brand-soft"
          }`}
        >
          {isPinned ? pinnedLabel : "고정하기"}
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
