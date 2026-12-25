"use client";

import type { EvaluatedProduct, RecommendationEvaluationResult } from "../types";
import { ProductCard } from "./ProductCard";
import { UnfoldingBox } from "./UnfoldingBox";

const isNotPinned = (item: EvaluatedProduct) => !item.isPinned;

interface RecommendationBucketsProps {
  evaluation: RecommendationEvaluationResult;
  /** 처음 나타날 때 추천 후보 상자를 위에서 아래로 펼칠지 */
  unfoldsCandidates: boolean;
  onTogglePin: (productId: string) => void;
  onDismissMismatch: (productId: string) => void;
  onRelaxBlockingCondition: () => void;
}

export function RecommendationBuckets({
  evaluation,
  unfoldsCandidates,
  onTogglePin,
  onDismissMismatch,
  onRelaxBlockingCondition,
}: RecommendationBucketsProps) {
  const { recommended, pinnedItems, blockedByConditionIds } = evaluation;
  // 고정한 상품은 "고른 상품 유지"에만 보여 주고 다른 칸과 개수에서는 뺀다
  const candidates = recommended.filter(isNotPinned);
  const needsCheck = evaluation.needsCheck.filter(isNotPinned);
  const excluded = evaluation.excluded.filter(isNotPinned);
  const previousMismatches = evaluation.previousMismatches.filter(isNotPinned);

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
              <div key={`pinned-${item.product.productId}`} className="flex flex-col gap-1">
                {item.conflictReasons.length > 0 && (
                  <p className="rounded-lg bg-danger-soft px-2 py-1 text-[11px] font-bold text-danger">
                    새 조건과 충돌: {item.conflictReasons[0]}
                  </p>
                )}
                {/* 남은 높이를 카드가 채워서 같은 줄 카드의 아래쪽과 버튼이 맞는다 */}
                <div className="grid flex-1">
                  <ProductCard item={item} onTogglePin={onTogglePin} pinnedLabel="고정 해제" />
                </div>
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

      <UnfoldingBox
        label={`추천 후보 (${candidates.length})`}
        unfolds={unfoldsCandidates}
        after={
          <>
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
          </>
        }
      >
        {recommended.length > 0 && candidates.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm font-bold text-foreground">
            추천 후보를 모두 고정했어요.
          </p>
        ) : candidates.length === 0 ? (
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
            {candidates.map((item) => (
              <ProductCard key={item.product.productId} item={item} onTogglePin={onTogglePin} />
            ))}
          </div>
        )}
      </UnfoldingBox>
    </div>
  );
}
