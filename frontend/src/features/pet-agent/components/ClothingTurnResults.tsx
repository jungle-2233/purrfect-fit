"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { AssetImage } from "@/components/AssetImage";
import { productImage } from "@/entities/product/api";
import { useWishlist } from "@/entities/product/useWishlist";
import type { ClothingRecommendation, ClothingTurnResponse } from "../types";

function ProductCard({ item, children }: {
  item: Pick<ClothingRecommendation, "productId" | "name" | "price" | "imageUrl">;
  children: ReactNode;
}) {
  return (
    <article className="flex gap-3 rounded-2xl border border-surface-border bg-surface p-3">
      <AssetImage alt="" src={productImage(item)} width={64} height={64}
        className="size-16 shrink-0 rounded-xl bg-white object-contain" />
      <div className="min-w-0 space-y-1">
        <h4 className="text-sm font-bold">{item.name}</h4>
        <p className="text-xs">기본가 {item.price.toLocaleString("ko-KR")}원</p>
        {children}
      </div>
    </article>
  );
}

function ClothingCard({ item, petId }: { item: ClothingRecommendation; petId: string }) {
  const { liked, toggle } = useWishlist(item.productId);
  const sizeId = item.size.recommendedSizeId;
  const href = sizeId
    ? { pathname: `/products/${item.productId}`, query: { petId, sizeId } }
    : `/products/${item.productId}`;

  return (
    <ProductCard item={item}>
      {item.reasons.map((reason) => <p key={reason} className="text-xs text-foreground-muted">{reason}</p>)}
      <div className="flex flex-wrap gap-3 pt-1 text-xs font-bold text-brand">
        <Link href={href}>자세히 보기 ›</Link>
        {item.size.availability === "sold_out" ? (
          <button type="button" aria-pressed={liked} className="cursor-pointer" onClick={toggle}>
            {liked ? "찜 해제" : "찜해 두기"}
          </button>
        ) : item.needsCheckAction && <span className="font-normal">{item.needsCheckAction}</span>}
      </div>
    </ProductCard>
  );
}

export function ClothingTurnResults({ answer }: { answer: ClothingTurnResponse }) {
  const { result, catalogMatches, petId, conditions, nextAction } = answer;
  if (catalogMatches) return (
    <div className="space-y-4 px-3 pb-4">
      <p className="text-xs font-bold text-foreground-muted">{conditions.join(" · ")}</p>
      {nextAction && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">{nextAction}</p>}
      {catalogMatches.items.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-bold text-brand">상품 검색 결과</h3>
        {catalogMatches.total > catalogMatches.items.length && (
          <p className="text-xs text-foreground-muted">
            전체 {catalogMatches.total}개 중 {catalogMatches.items.length}개 표시
          </p>
        )}
        {catalogMatches.items.map(item => <ProductCard key={item.productId} item={item}>
          <p className="text-xs text-foreground-muted">{item.isSoldOut ? "품절" : "재고 있음"}</p>
          <Link className="text-xs font-bold text-brand" href={`/products/${item.productId}`}>자세히 보기 ›</Link>
        </ProductCard>)}
      </section>}
    </div>
  );
  if (!result) return null;

  return (
    <div className="space-y-4 px-3 pb-4">
      <p className="text-xs font-bold text-foreground-muted">{conditions.join(" · ")}</p>
      {nextAction && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">{nextAction}</p>}
      {result.recommended.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-bold text-safe">바로 살 수 있는 옷</h3>
        {result.recommended.map((item) => <ClothingCard key={item.productId} item={item} petId={petId} />)}
      </section>}
      {result.needsCheck.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-bold text-warn">확인이 필요한 옷</h3>
        {result.needsCheck.map((item) => <ClothingCard key={item.productId} item={item} petId={petId} />)}
      </section>}
      {result.excluded.length > 0 && (
        <details className="rounded-xl border border-surface-border p-3 text-sm">
          <summary className="cursor-pointer font-bold">추천하지 않은 옷 {result.excluded.length}개</summary>
          <ul className="mt-2 space-y-2 text-xs">
            {result.excluded.map((item) => (
              <li key={item.productId}>{item.name} · {item.conflictReasons[0]}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
