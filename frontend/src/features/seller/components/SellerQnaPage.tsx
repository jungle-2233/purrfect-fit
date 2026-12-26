"use client";

import { Card } from "@/components/Card";
import { formatKoreanDateTime, humanizeSellerText } from "../formatters";
import { useSellerQna } from "../hooks/useSellerQna";
import type { SellerAiAnswered, SellerQnaSummary } from "../types";
import { SellerFrame } from "./SellerFrame";
import { SellerQnaClusterCard } from "./SellerQnaClusterCard";
import { QnaSkeletonBody, SELLER_PAGE_META } from "./SellerSkeletons";
import { SellerStatusBadge } from "./SellerStatusBadge";

function QnaSkeleton() {
  return (
    <SellerFrame {...SELLER_PAGE_META.qna} activeHref="/seller/qna">
      <QnaSkeletonBody />
    </SellerFrame>
  );
}

function QnaError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <SellerFrame {...SELLER_PAGE_META.qna} activeHref="/seller/qna">
      <section role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-(--line) bg-white p-6">
        <h2 className="text-lg font-bold text-(--danger)">Q&A 데이터를 불러오지 못했어요</h2>
        <p className="text-sm text-(--sub)">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="cursor-pointer rounded-[12px] bg-(--brand) px-4 py-2.5 text-sm font-bold text-white transition hover:bg-brand-hover"
        >
          다시 시도
        </button>
      </section>
    </SellerFrame>
  );
}

function RecoveryLoopBanner({ summary }: { summary: SellerQnaSummary }) {
  const steps = [
    {
      step: "오늘 문의",
      label: "접수된 상품 문의",
      value: `${summary.todayIncoming}건`,
      sub: "치수 · 성분 · 일반 문의",
      toneClass: "bg-white text-foreground border border-(--line)",
    },
    {
      step: "자동 답변",
      label: "상품 정보 기반 답변 완료",
      value: `${summary.aiAnsweredCount}건`,
      sub: "등록된 상세 정보로 즉시 안내",
      toneClass: "bg-safe-soft text-safe",
    },
    {
      step: "답변 대기",
      label: `판매자 확인 필요 · ${summary.pendingClusterCount}건`,
      value: `${summary.pendingSellerCount}건`,
      sub: "비슷한 문의 묶음 일괄 답변 가능",
      toneClass:
        summary.pendingClusterCount > 0
          ? "bg-warn-soft text-warn"
          : "bg-(--field) text-(--sub)",
    },
  ];

  return (
    <Card title="문의 처리 현황">
      <div className="grid gap-3">
        <div className="grid gap-3 md:grid-cols-3">
          {steps.map((item) => (
            <div key={item.step} className="rounded-xl border border-(--line) bg-(--field) p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-(--sub)">{item.step}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${item.toneClass}`}>
                  {item.value}
                </span>
              </div>
              <p className="mt-2 text-sm font-bold text-foreground">{item.label}</p>
              <p className="mt-1 text-xs text-(--sub)">{item.sub}</p>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

function AiAnsweredSection({ items }: { items: SellerAiAnswered[] }) {
  return (
    <Card title={`자동 답변 완료 내역 (${items.length})`}>
      {items.length === 0 ? (
        <p className="rounded-xl bg-(--field) px-4 py-6 text-center text-sm text-(--sub)">
          아직 완료된 답변 내역이 없어요.
        </p>
      ) : (
        <ul className="grid gap-3">
          {items.map((item) => (
            <li
              key={item.inquiryId}
              className="grid gap-2 rounded-xl border border-(--line) bg-(--field) p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <SellerStatusBadge tone="safe" label="자동 답변" />
                  {item.evidenceSource && (
                    <span className="rounded-full border border-(--line) bg-white px-2.5 py-0.5 text-xs font-bold text-(--brand)">
                      근거: {humanizeSellerText(item.evidenceSource)}
                    </span>
                  )}
                  <span className="text-xs font-bold text-(--sub)">
                    {item.productName} · {item.buyerLabel}
                  </span>
                </div>
                <span className="text-xs text-(--sub)">{formatKoreanDateTime(item.answeredAt)}</span>
              </div>
              <p className="text-sm font-bold text-foreground">Q. {item.questionText}</p>
              {item.aiAnswer && (
                <p className="rounded-lg bg-white px-3 py-2.5 text-xs leading-5 whitespace-pre-line text-foreground">
                  A. {item.aiAnswer}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function SellerQnaPage() {
  const {
    data,
    storeName,
    badges,
    loading,
    error,
    statusMessage,
    submittingClusterKey,
    clusterErrors,
    getDraft,
    updateDraft,
    submitCluster,
    retry,
  } = useSellerQna();

  if (loading && !data) return <QnaSkeleton />;
  if (error && !data) return <QnaError message={error} onRetry={retry} />;
  if (!data) return null;

  return (
    <SellerFrame
      {...SELLER_PAGE_META.qna}
      storeName={storeName}
      badges={badges}
      activeHref="/seller/qna"
    >
      <RecoveryLoopBanner summary={data.summary} />

      {statusMessage && (
        <p
          role="status"
          className="rounded-2xl border border-(--line) bg-safe-soft px-4 py-3 text-sm font-bold text-safe"
        >
          {statusMessage}
        </p>
      )}

      <Card title={`판매자 확인 대기 묶음 (${data.pendingClusters.length})`}>
        {data.pendingClusters.length === 0 ? (
          <p className="rounded-xl bg-(--field) px-4 py-8 text-center text-sm text-(--sub)">
            판매자 확인이 필요한 누락 스펙 문의가 모두 처리됐어요.
          </p>
        ) : (
          <div className="grid gap-4">
            {data.pendingClusters.map((cluster) => (
              <SellerQnaClusterCard
                key={cluster.clusterKey}
                cluster={cluster}
                draft={getDraft(cluster)}
                isSubmitting={submittingClusterKey === cluster.clusterKey}
                error={clusterErrors[cluster.clusterKey]}
                onChangeDraft={(patch) => updateDraft(cluster, patch)}
                onSubmit={() => submitCluster(cluster)}
              />
            ))}
          </div>
        )}
      </Card>

      <AiAnsweredSection items={data.aiAnsweredList} />
    </SellerFrame>
  );
}
