"use client";

import type { RecommendationEvaluationResult } from "../types";
import { HomeProductCard, ProductCard } from "./ProductCard";

interface RecommendationBucketsProps {
  isHomeMode: boolean;
  evaluation: RecommendationEvaluationResult;
  onTogglePin: (productId: string) => void;
  onDismissMismatch: (productId: string) => void;
  onRelaxBlockingCondition: () => void;
}

export function RecommendationBuckets({
  isHomeMode,
  evaluation,
  onTogglePin,
  onDismissMismatch,
  onRelaxBlockingCondition,
}: RecommendationBucketsProps) {
  const {
    recommended,
    needsCheck,
    excluded,
    pinnedItems,
    previousMismatches,
    blockedByConditionIds,
  } = evaluation;

  if (isHomeMode) {
    const allItems = [...recommended, ...needsCheck, ...excluded];
    const homeCards = allItems
      .filter((item) => item.product.showOnHome)
      .slice(0, 6);
    const displayCards = homeCards.length > 0 ? homeCards : allItems.slice(0, 6);

    return (
      <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
        {displayCards.map((item) => (
          <HomeProductCard
            key={item.product.productId}
            product={item.product}
            onAction={onTogglePin}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {pinnedItems.length > 0 && (
        <section className="space-y-2 rounded-[22px] border border-brand/25 bg-brand-soft/45 p-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[13px] font-bold text-brand">
              고른 상품 유지 ({pinnedItems.length})
            </h3>
            <span className="text-[11px] text-foreground-muted">
              조건 변경 시 임의 해제 없음
            </span>
          </div>
          <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
            {pinnedItems.map((item) => (
              <div key={`pinned-${item.product.productId}`} className="space-y-1">
                {item.conflictReasons.length > 0 && (
                  <p className="rounded-lg bg-danger-soft px-2 py-1 text-[11px] font-bold text-danger">
                    새 조건과 충돌: {item.conflictReasons[0]}
                  </p>
                )}
                <ProductCard item={item} onTogglePin={onTogglePin} />
              </div>
            ))}
          </div>
        </section>
      )}

      {previousMismatches.length > 0 && (
        <section className="space-y-2 rounded-[22px] border border-warn/40 bg-warn-soft/55 p-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[13px] font-bold text-warn">
              이전 추천 중 새 조건과 안 맞음 ({previousMismatches.length})
            </h3>
            <span className="text-[11px] text-foreground-muted">직접 제거/유지 선택</span>
          </div>
          <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
            {previousMismatches.map((item) => (
              <ProductCard
                key={`mismatch-${item.product.productId}`}
                item={item}
                onTogglePin={onTogglePin}
                onDismissMismatch={onDismissMismatch}
              />
            ))}
          </div>
        </section>
      )}

      <section className="relative rounded-[26px] border-[1.5px] border-dashed border-[#4a2f27]/60 p-[10px]">
        <span className="absolute -top-[14px] right-[20px] rounded-[8px] bg-brand px-[12px] py-[4px] text-[12px] font-bold text-white">
          추천 후보 ({recommended.length})
        </span>
        {recommended.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm font-bold text-foreground">
              조건과 근거를 모두 충족하는 상품이 0건입니다.
            </p>
            <p className="mt-1 text-xs text-foreground-muted">
              미확인·불일치 상품으로 억지 추천하지 않습니다.
            </p>
            {blockedByConditionIds.length > 0 && (
              <button
                type="button"
                onClick={onRelaxBlockingCondition}
                className="mt-3 rounded-[16px] bg-brand px-4 py-2 text-xs font-bold text-white hover:bg-brand-hover"
              >
                걸린 조건 완화하기
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
            {recommended.map((item) => (
              <ProductCard key={item.product.productId} item={item} onTogglePin={onTogglePin} />
            ))}
          </div>
        )}
      </section>

      {needsCheck.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-[13px] font-bold text-warn">
            확인 필요 · 미확인 ({needsCheck.length})
          </h3>
          <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
            {needsCheck.map((item) => (
              <ProductCard key={item.product.productId} item={item} onTogglePin={onTogglePin} />
            ))}
          </div>
        </section>
      )}

      {excluded.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-[13px] font-bold text-danger">
            제외 · 기구매 ({excluded.length})
          </h3>
          <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
            {excluded.map((item) => (
              <ProductCard key={item.product.productId} item={item} onTogglePin={onTogglePin} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
