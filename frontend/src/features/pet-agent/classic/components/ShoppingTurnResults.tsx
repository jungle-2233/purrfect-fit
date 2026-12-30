"use client";

import { productImage } from "@/entities/product/api";
import { tagLabels } from "@/entities/product/tags";
import { useWishlist } from "@/entities/product/useWishlist";
import { CARD_GRID, CARD_PHOTO } from "../closetLayout";
import { cardReasons, exclusionReason, mentionsProduct, nextAction, regularCardNotice } from "../../recommendationPanel";
import type { ShoppingProduct, ShoppingTurnResponse } from "../../types";
import { ProductDialogButton } from "../../components/ProductDialog";
import { CARD_HIT_AREA, DisplayCard } from "./ProductCard";

interface TryOnProps {
  question: string;
  wornProductId: string | null;
  onTryOn: (productId: string) => void;
}

function ResultCard({ item, petId, needsCheck = false, notice, wornProductId, onTryOn, question }: TryOnProps & {
  item: ShoppingProduct; petId: string; needsCheck?: boolean; notice?: string;
}) {
  const { liked, toggle } = useWishlist(item.productId);
  const sizeId = item.size.recommendedSizeId;
  const reasons = notice ? [notice] : cardReasons(item, needsCheck);
  const query = {
    petId,
    ...(sizeId ? { sizeId } : {}),
    ...(needsCheck ? { check: "1", checkAction: reasons.join(" ") } : {}),
  };
  const canTryOn = item.category === "clothes";

  return (
    <DisplayCard
      product={{ ...item, imageUrl: productImage(item), imageFit: "cover", actionLabel: canTryOn ? "입혀보기" : "자세히 보기" }}
      detailQuery={canTryOn ? undefined : query}
      title={<ProductDialogButton productId={item.productId} query={query} className={CARD_HIT_AREA}>
        {mentionsProduct(question, item.name)
          ? <mark className="bg-warn-soft text-brand">{item.name}</mark>
          : item.name}
      </ProductDialogButton>}
      isWorn={wornProductId === item.productId}
      onAction={() => onTryOn(item.productId)}
    >
      <div className="space-y-1 px-1 pb-3 pt-1 text-xs leading-relaxed wrap-anywhere">
        {reasons.map((reason) => (
          <p key={reason} className={needsCheck && reason === reasons[0] ? "text-warn" : "text-foreground-muted"}>
            {reason}
          </p>
        ))}
        {!needsCheck && item.matchedLikes.length > 0 && (
          <p className="text-foreground-muted">선호 반영: {item.matchedLikes.map((like) => tagLabels([like])[0] ?? like).join(" · ")}</p>
        )}
        {item.size.availability === "sold_out" && (
          <button type="button" aria-pressed={liked} className="relative min-h-9 cursor-pointer font-bold text-brand" onClick={toggle}>
            {liked ? "찜 해제" : "찜해 두기"}
          </button>
        )}
      </div>
    </DisplayCard>
  );
}

export function ShoppingSearchSkeleton() {
  return (
    <div aria-hidden className="px-[10px] opacity-100 transition-opacity delay-150 duration-100 starting:opacity-0">
      <div className="mb-5 h-4 w-24 rounded-full bg-surface-muted" />
      <div className="mb-2 h-5 w-32 rounded-full bg-surface-muted" />
      <div className={`${CARD_GRID} motion-safe:animate-pulse`}>
        {[0, 1, 2].map((index) => (
          <div key={index} className="rounded-[20px] border border-surface-border bg-surface p-[11px] max-sm:p-[8px] max-lg:last:hidden">
            <div className={`rounded-[14px] bg-surface-muted ${CARD_PHOTO}`} />
            <div className="mt-3 h-4 w-4/5 rounded-full bg-surface-muted" />
            <div className="mt-3 h-3 w-2/5 rounded-full bg-surface-muted" />
            <div className="mt-5 h-3 w-3/4 rounded-full bg-surface-muted" />
            <div className="mt-5 h-[38px] rounded-full bg-surface-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ShoppingTurnResults({ answer, ...tryOn }: TryOnProps & { answer: ShoppingTurnResponse }) {
  const { status, result, petId, conditions } = answer;
  const guidance = nextAction(answer);
  if (status !== "evaluated" || !result) return null;

  return (
    <div className="space-y-5 px-[10px] pb-4 motion-safe:transition-opacity motion-safe:duration-150 motion-safe:starting:opacity-0">
      <p className="text-xs font-bold text-foreground-muted">{conditions.join(" · ")}</p>
      {guidance && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn">{guidance}</p>}
      {result.recommended.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-bold text-safe">조건에 맞는 상품</h3>
        <div className={CARD_GRID}>
          {result.recommended.map((item) => (
            <ResultCard key={item.productId} item={item} petId={petId} {...tryOn} />
          ))}
        </div>
      </section>}
      {result.needsCheck.length > 0 && <section className="space-y-2">
        <h3 className="text-sm font-bold text-warn">확인이 필요한 상품</h3>
        <div className={CARD_GRID}>
          {result.needsCheck.map((item) => (
            <ResultCard key={item.productId} item={item} petId={petId}
              notice={regularCardNotice(answer, item.productId)} needsCheck {...tryOn} />
          ))}
        </div>
      </section>}
      {result.excluded.length > 0 && (
        <details className="rounded-xl border border-surface-border p-3 text-sm">
          <summary className="cursor-pointer font-bold">추천하지 않은 상품 {result.excluded.length}개</summary>
          <ul className="mt-2 space-y-2 text-xs">
            {result.excluded.map((item) => (
              <li key={item.productId}>{item.name} · {exclusionReason(item)}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
