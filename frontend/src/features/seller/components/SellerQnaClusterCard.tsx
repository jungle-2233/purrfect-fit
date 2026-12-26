"use client";

import { useState } from "react";
import { formatKoreanDateTime } from "../formatters";
import {
  formatMissingFieldLabel,
  getQnaActionType,
  type QnaClusterDraft,
} from "../hooks/useSellerQna";
import type { SellerQnaCluster, SellerQnaInquiryType } from "../types";
import { SellerQnaActionForm } from "./SellerQnaActionForm";
import { SellerStatusBadge, type SellerBadgeTone } from "./SellerStatusBadge";

interface SellerQnaClusterCardProps {
  cluster: SellerQnaCluster;
  draft: QnaClusterDraft;
  isSubmitting: boolean;
  error?: string;
  onChangeDraft: (patch: Partial<QnaClusterDraft>) => void;
  onSubmit: () => void;
}

const INQUIRY_TYPE_META: Record<SellerQnaInquiryType, { label: string; tone: SellerBadgeTone }> = {
  size_missing: { label: "누락 치수 확인", tone: "danger" },
  ingredient_source: { label: "원료 포함 확인", tone: "warn" },
  measure_basis: { label: "측정 기준 확인", tone: "warn" },
  general: { label: "일반 문의", tone: "neutral" },
};

export function SellerQnaClusterCard({
  cluster,
  draft,
  isSubmitting,
  error,
  onChangeDraft,
  onSubmit,
}: SellerQnaClusterCardProps) {
  const [expanded, setExpanded] = useState(false);
  const typeMeta = INQUIRY_TYPE_META[cluster.inquiryType];
  const actionType = getQnaActionType(cluster.inquiryType);
  const fieldLabel = formatMissingFieldLabel(cluster.targetField, cluster.sizeLabel);
  const representativeQuestion =
    cluster.sampleQuestions[0] ?? cluster.inquiries[0]?.questionText ?? "";
  const latestCreatedAt = cluster.inquiries[0]?.createdAt ?? "";

  return (
    <article className="grid gap-4 rounded-2xl border border-(--line) bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <SellerStatusBadge tone={typeMeta.tone} label={typeMeta.label} />
            <span className="text-xs font-bold text-(--brand)">{fieldLabel}</span>
          </div>
          <h3 className="mt-1 truncate text-base font-bold text-foreground">
            {cluster.productName}
          </h3>
        </div>
        {latestCreatedAt && (
          <span className="shrink-0 text-xs text-(--sub)">{formatKoreanDateTime(latestCreatedAt)}</span>
        )}
      </div>

      <div className="rounded-xl bg-(--field) p-4">
        <p className="text-xs font-bold text-(--sub)">대표 질문</p>
        <p className="mt-1 text-sm font-bold leading-6 text-foreground">
          “{representativeQuestion}”
        </p>
        {cluster.sampleQuestions.length > 1 && (
          <ul className="mt-2 grid gap-1 text-xs text-(--sub)">
            {cluster.sampleQuestions.slice(1).map((question, index) => (
              <li key={`${cluster.clusterKey}-sample-${index}`}>· “{question}”</li>
            ))}
          </ul>
        )}

        {cluster.inquiries.length > 0 && (
          <div className="mt-3 border-t border-(--line) pt-2.5">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="cursor-pointer text-xs font-bold text-(--brand) hover:underline"
            >
              {expanded
                ? "개별 문의 접기 ▲"
                : `묶인 문의 ${cluster.inquiries.length}건 상세 보기 ▼`}
            </button>
            {expanded && (
              <ul className="mt-2 grid gap-1.5">
                {cluster.inquiries.map((item) => (
                  <li
                    key={item.inquiryId}
                    className="rounded-lg bg-white px-3 py-2 text-xs text-(--sub)"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-foreground">{item.buyerLabel}</span>
                      <span>
                        대기 반려견 {item.waitingPetCount}마리 · {formatKoreanDateTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-foreground">{item.questionText}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="rounded-[10px] bg-(--notice) px-3.5 py-2.5 text-xs font-bold text-(--brand)">
        {actionType === "reply_only"
          ? `동일 문의 ${cluster.questionCount}건 일괄 답변`
          : `동일 문의 ${cluster.questionCount}건 일괄 답변 · 상품 정보 업데이트`}
      </div>

      <SellerQnaActionForm
        cluster={cluster}
        fieldLabel={fieldLabel}
        draft={draft}
        isSubmitting={isSubmitting}
        error={error}
        onChangeDraft={onChangeDraft}
        onSubmit={onSubmit}
      />
    </article>
  );
}
