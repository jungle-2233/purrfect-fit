"use client";

import { AssetImage } from "@/components/AssetImage";
import { ErrorText } from "@/components/Card";
import {
  formatFieldLabel,
  formatKoreanDateTime,
  formatSpecValue,
  humanizeSellerText,
} from "../formatters";
import type { InspectionDraft } from "../hooks/useSellerInspections";
import type { SellerInspectionDecision, SellerInspectionItem } from "../types";
import { SellerStatusBadge, type SellerBadgeTone } from "./SellerStatusBadge";

interface PendingInspectionCardProps {
  item: SellerInspectionItem;
  draft: InspectionDraft;
  isSubmitting: boolean;
  error?: string;
  onChangeDraft: (patch: Partial<InspectionDraft>) => void;
  onDecide: (decision: SellerInspectionDecision) => void;
}

const DECISION_BADGE: Record<
  SellerInspectionDecision,
  { label: string; tone: SellerBadgeTone }
> = {
  approved: { label: "승인 반영", tone: "safe" },
  modified: { label: "수정 반영", tone: "warn" },
  rejected: { label: "반려 유지", tone: "neutral" },
};

function isImageCropRef(cropRef: string): boolean {
  return (
    cropRef.startsWith("/") ||
    cropRef.startsWith("http://") ||
    cropRef.startsWith("https://") ||
    /\.(png|jpe?g|webp|gif|svg)$/i.test(cropRef)
  );
}

function EvidenceBlock({ item }: { item: SellerInspectionItem }) {
  return (
    <div className="grid gap-2 rounded-xl bg-(--field) p-3.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-(--brand)">확인 근거</span>
        <SellerStatusBadge
          tone={item.inspectionType === "fit_correction" ? "warn" : "neutral"}
          label={item.inspectionType === "fit_correction" ? "실착 리뷰 집계" : "상세 이미지 확인"}
        />
      </div>
      <p className="leading-5 text-foreground">{humanizeSellerText(item.evidenceSummary)}</p>
      {item.cropRef && (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          {isImageCropRef(item.cropRef) && (
            <div className="size-16 shrink-0 overflow-hidden rounded-lg border border-(--line) bg-white">
              <AssetImage
                src={item.cropRef}
                alt={`${item.productName} 추출 근거 이미지`}
                width={64}
                height={64}
                className="size-full object-cover"
              />
            </div>
          )}
          <span className="rounded-lg border border-(--line) bg-white px-2.5 py-1 text-[11px] font-semibold text-(--sub)">
            {item.inspectionType === "fit_correction"
              ? "실착 후기 집계 근거 상품 이미지"
              : "상품 상세 이미지 참조"}
          </span>
        </div>
      )}
    </div>
  );
}

export function PendingInspectionCard({
  item,
  draft,
  isSubmitting,
  error,
  onChangeDraft,
  onDecide,
}: PendingInspectionCardProps) {
  const modifiedId = `inspection-mod-${item.inspectionId}`;
  const noteId = `inspection-note-${item.inspectionId}`;
  const errorId = `inspection-err-${item.inspectionId}`;
  const isFit = item.inspectionType === "fit_correction";

  return (
    <article className="grid gap-4 rounded-2xl border border-(--line) bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <SellerStatusBadge
              tone={isFit ? "warn" : "danger"}
              label={isFit ? "실착 보정 제안" : "상세 정보 확인"}
            />
            <span className="text-xs font-bold text-(--brand)">
              {formatFieldLabel(item.targetField)}
            </span>
            {item.sizeLabel && (
              <span className="rounded-full bg-(--chip) px-2.5 py-0.5 text-xs font-bold text-(--brand)">
                사이즈 {item.sizeLabel}
              </span>
            )}
          </div>
          <h3 className="text-base font-bold text-foreground">{item.productName}</h3>
        </div>
        <span className="text-xs text-(--sub)">요청: {formatKoreanDateTime(item.createdAt)}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-(--line) bg-(--field) p-3.5">
          <span className="text-xs font-bold text-(--sub)">현재 등록 정보</span>
          <p className="mt-1 text-base font-bold text-foreground">
            {formatSpecValue(item.currentValue, item.targetField)}
          </p>
        </div>
        <div className="rounded-xl border border-(--brand-soft) bg-(--notice) p-3.5">
          <span className="text-xs font-bold text-(--brand)">
            {isFit ? "실착 보정 제안 값" : "제안 값"}
          </span>
          <p className="mt-1 text-base font-bold text-(--brand)">
            {formatSpecValue(item.proposedValue, item.targetField)}
          </p>
        </div>
      </div>

      <EvidenceBlock item={item} />

      <div className="grid gap-3 rounded-xl border border-(--line) bg-(--field) p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor={modifiedId} className="text-xs font-bold text-(--brand)">
              수정 후 반영 값
            </label>
            <input
              id={modifiedId}
              type="text"
              value={draft.modifiedValue}
              onChange={(event) => onChangeDraft({ modifiedValue: event.target.value })}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              placeholder="직접 수정할 값을 입력해 주세요"
              className="h-10 rounded-[10px] border border-(--line) bg-white px-3 text-sm font-bold outline-none focus:border-(--brand)"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={noteId} className="text-xs text-(--sub)">
              메모 (선택)
            </label>
            <input
              id={noteId}
              type="text"
              value={draft.decisionNote}
              onChange={(event) => onChangeDraft({ decisionNote: event.target.value })}
              placeholder="예: 실측 재확인 후 반영"
              className="h-10 rounded-[10px] border border-(--line) bg-white px-3 text-sm outline-none focus:border-(--brand)"
            />
          </div>
        </div>

        <ErrorText id={errorId}>{error}</ErrorText>

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onDecide("rejected")}
            className="cursor-pointer rounded-[12px] border border-(--line) bg-white px-4 py-2 text-xs font-bold text-(--sub) transition hover:border-(--brand) hover:text-(--brand) disabled:cursor-not-allowed disabled:opacity-60"
          >
            반려(유지)
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onDecide("modified")}
            className="cursor-pointer rounded-[12px] border border-(--brand) bg-(--chip) px-4 py-2 text-xs font-bold text-(--brand) transition hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-60"
          >
            수정 후 반영
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onDecide("approved")}
            className="cursor-pointer rounded-[12px] bg-(--brand) px-4 py-2 text-xs font-bold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "처리 중..." : "승인(반영)"}
          </button>
        </div>
      </div>
    </article>
  );
}

export function ResolvedInspectionRow({ item }: { item: SellerInspectionItem }) {
  const decision = item.status === "pending" ? "rejected" : item.status;
  const badge = DECISION_BADGE[decision];
  const finalValue =
    decision === "rejected"
      ? (item.currentValue ?? "기존 값 유지")
      : decision === "approved"
        ? (item.proposedValue ?? "-")
        : (item.appliedValue ?? item.currentValue ?? item.proposedValue ?? "-");

  return (
    <li className="grid gap-2 rounded-xl border border-(--line) bg-(--field) p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SellerStatusBadge tone={badge.tone} label={badge.label} />
          <span className="text-sm font-bold text-foreground">{item.productName}</span>
          <span className="text-xs font-bold text-(--sub)">
            {item.sizeLabel ? `${item.sizeLabel} · ` : ""}
            {formatFieldLabel(item.targetField)}
          </span>
        </div>
        <span className="text-xs text-(--sub)">처리: {formatKoreanDateTime(item.resolvedAt)}</span>
      </div>
      <p className="text-xs text-foreground">
        반영 결과: <strong className="text-(--brand)">{formatSpecValue(finalValue, item.targetField)}</strong>
        {item.proposedValue && decision !== "approved" && (
          <span className="ml-2 text-(--sub)">
            (제안: {formatSpecValue(item.proposedValue, item.targetField)})
          </span>
        )}
      </p>
      {item.decisionNote && (
        <p className="rounded-lg bg-white px-3 py-2 text-xs text-(--sub)">
          메모: {item.decisionNote}
        </p>
      )}
    </li>
  );
}
