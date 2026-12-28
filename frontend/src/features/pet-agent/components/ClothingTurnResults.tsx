"use client";

import Link from "next/link";
import { productImage } from "@/entities/product/api";
import { useWishlist } from "@/entities/product/useWishlist";
import { CARD_GRID } from "../closetLayout";
import { mentionsProduct } from "../recommendationPanel";
import type { ClothingRecommendation, ClothingTurnResponse } from "../types";
import { CARD_HIT_AREA, DisplayCard } from "./ProductCard";

interface TryOnProps {
  question: string;
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
}

function ClothingCard({ item, petId, needsCheck = false, horizontal, wornProductId, onTryOn, question }: TryOnProps & {
  item: ClothingRecommendation; petId: string; needsCheck?: boolean; horizontal?: boolean;
}) {
  const { liked, toggle } = useWishlist(item.productId);
  const sizeId = item.size.recommendedSizeId;
  const query = {
    petId,
    ...(sizeId ? { sizeId } : {}),
    ...(needsCheck ? { check: "1", checkAction: item.needsCheckAction ?? "" } : {}),
  };
  const href = needsCheck || sizeId
    ? { pathname: `/products/${item.productId}`, query }
    : `/products/${item.productId}`;
  const reasons = [...new Set([item.needsCheckAction, ...item.reasons].filter(Boolean))];

  return (
    <DisplayCard
      horizontal={horizontal}
      product={{ ...item, imageUrl: productImage(item), imageFit: "cover", actionLabel: "입혀보기" }}
      title={<Link href={href} className={CARD_HIT_AREA}>
        {mentionsProduct(question, item.name)
          ? <mark className="bg-warn-soft text-brand">{item.name}</mark>
          : item.name}
      </Link>}
      isWorn={wornProductId === item.productId}
      onAction={() => onTryOn(item.productId)}
    >
      <div className="space-y-1 px-1 pb-3 pt-1 text-xs leading-relaxed wrap-anywhere">
        {reasons.map((reason) => (
          <p key={reason} className={reason === item.needsCheckAction ? "text-warn" : "text-foreground-muted"}>
            {reason}
          </p>
        ))}
        {item.size.availability === "sold_out" && (
          <button type="button" aria-pressed={liked} className="relative min-h-9 cursor-pointer font-bold text-brand" onClick={toggle}>
            {liked ? "찜 해제" : "찜해 두기"}
          </button>
        )}
      </div>
    </DisplayCard>
  );
}

export function ClothingTurnResults({ answer, ...tryOn }: TryOnProps & { answer: ClothingTurnResponse }) {
  const { status, result, petId, conditions, nextAction } = answer;
  if (status !== "evaluated" || !result) return null;

  return (
    <div className="space-y-5 px-[10px] pb-4 motion-safe:transition-opacity motion-safe:duration-150 motion-safe:starting:opacity-0">
      <p className="text-xs font-bold text-foreground-muted">{conditions.join(" · ")}</p>
      {nextAction && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">{nextAction}</p>}
      {result.recommended.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-bold text-safe">바로 살 수 있는 옷</h3>
        <div className={result.recommended.length === 1 ? "" : CARD_GRID}>
          {result.recommended.map((item) => (
            <ClothingCard key={item.productId} item={item} petId={petId} horizontal={result.recommended.length === 1} {...tryOn} />
          ))}
        </div>
      </section>}
      {result.needsCheck.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-bold text-warn">확인이 필요한 옷</h3>
        <div className={CARD_GRID}>
          {result.needsCheck.map((item) => <ClothingCard key={item.productId} item={item} petId={petId} needsCheck {...tryOn} />)}
        </div>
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
