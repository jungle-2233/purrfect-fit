"use client";

import { Card, Note } from "@/components/Card";
import { useSellerInspections } from "../hooks/useSellerInspections";
import { SellerFrame } from "./SellerFrame";
import { PendingInspectionCard, ResolvedInspectionRow } from "./SellerInspectionCard";
import { InspectionsSkeletonBody, SELLER_PAGE_META } from "./SellerSkeletons";

function InspectionsSkeleton() {
  return (
    <SellerFrame {...SELLER_PAGE_META.inspections} activeHref="/seller/inspections">
      <InspectionsSkeletonBody />
    </SellerFrame>
  );
}

function InspectionsError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <SellerFrame {...SELLER_PAGE_META.inspections} activeHref="/seller/inspections">
      <section role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-(--line) bg-white p-6">
        <h2 className="text-lg font-bold text-(--danger)">검수 목록을 불러오지 못했어요</h2>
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

export function SellerInspectionsPage() {
  const {
    activeTab,
    setTab,
    storeName,
    badges,
    loading,
    error,
    counts,
    pendingItems,
    resolvedItems,
    submittingId,
    itemErrors,
    statusMessage,
    getDraft,
    updateDraft,
    decideItem,
    retry,
  } = useSellerInspections();

  const activeHref =
    activeTab === "fit_correction" ? "/seller/inspections?tab=fit" : "/seller/inspections";

  if (loading) return <InspectionsSkeleton />;
  if (error) return <InspectionsError message={error} onRetry={retry} />;

  const tabs = [
    {
      key: "ai_extract" as const,
      label: "상세 정보 추출 확인",
      count: counts.aiExtractPending,
    },
    {
      key: "fit_correction" as const,
      label: "실착 치수 보정 제안",
      count: counts.fitCorrectionPending,
    },
  ];

  return (
    <SellerFrame
      {...SELLER_PAGE_META.inspections}
      storeName={storeName}
      badges={badges}
      activeHref={activeHref}
    >
      <section className="grid gap-4 rounded-2xl border border-(--line) bg-white p-5">
        <Note>
          제안 근거를 확인한 뒤 승인, 수정 반영, 또는 반려(기존 값 유지)를 선택해 주세요.
        </Note>

        <div className="flex flex-wrap gap-6 border-b border-(--line)" role="group" aria-label="검수 유형 선택">
          {tabs.map(({ key, label, count }) => (
            <button
              key={key}
              type="button"
              aria-pressed={activeTab === key}
              onClick={() => setTab(key)}
              className="-mb-px cursor-pointer border-b-[3px] border-transparent py-3 text-base font-bold text-(--sub) aria-pressed:border-(--brand) aria-pressed:text-(--brand)"
            >
              {label}{" "}
              <span className="ml-1 rounded-full bg-(--chip) px-2 py-0.5 text-xs text-(--brand)">
                {count}
              </span>
            </button>
          ))}
        </div>

        {statusMessage && (
          <p
            role="status"
            className="rounded-xl bg-safe-soft px-4 py-3 text-sm font-bold text-safe"
          >
            {statusMessage}
          </p>
        )}

        {pendingItems.length === 0 ? (
          <p className="rounded-xl bg-(--field) px-4 py-10 text-center text-sm text-(--sub)">
            {activeTab === "ai_extract"
              ? "확인 대기 중인 상세 정보 수정 제안이 없어요."
              : "확인 대기 중인 실착 치수 보정 제안이 없어요."}
          </p>
        ) : (
          <div className="grid gap-4">
            {pendingItems.map((item) => (
              <PendingInspectionCard
                key={item.inspectionId}
                item={item}
                draft={getDraft(item)}
                isSubmitting={submittingId === item.inspectionId}
                error={itemErrors[item.inspectionId]}
                onChangeDraft={(patch) => updateDraft(item, patch)}
                onDecide={(decision) => decideItem(item, decision)}
              />
            ))}
          </div>
        )}
      </section>

      <Card title={`처리 이력 (${resolvedItems.length})`}>
        {resolvedItems.length === 0 ? (
          <p className="rounded-xl bg-(--field) px-4 py-6 text-center text-sm text-(--sub)">
            아직 처리된 검수 이력이 없어요.
          </p>
        ) : (
          <ul className="grid gap-3">
            {resolvedItems.map((item) => (
              <ResolvedInspectionRow key={item.inspectionId} item={item} />
            ))}
          </ul>
        )}
      </Card>
    </SellerFrame>
  );
}
