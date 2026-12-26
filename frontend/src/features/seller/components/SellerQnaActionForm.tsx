"use client";

import { ErrorText } from "@/components/Card";
import { getQnaActionType, type QnaClusterDraft } from "../hooks/useSellerQna";
import type { SellerQnaCluster } from "../types";

const INGREDIENT_OPTIONS: Array<{
  value: "confirmed_included" | "confirmed_excluded" | "unconfirmed";
  label: string;
}> = [
  { value: "confirmed_included", label: "포함 확정" },
  { value: "confirmed_excluded", label: "미포함 확정" },
  { value: "unconfirmed", label: "확인 불가 유지" },
];

const MEASURE_BASIS_OPTIONS: Array<{ value: "single_x2" | "circumference"; label: string }> = [
  { value: "single_x2", label: "단면 ×2 계산" },
  { value: "circumference", label: "둘레 기준" },
];

interface SellerQnaActionFormProps {
  cluster: SellerQnaCluster;
  fieldLabel: string;
  draft: QnaClusterDraft;
  isSubmitting: boolean;
  error?: string;
  onChangeDraft: (patch: Partial<QnaClusterDraft>) => void;
  onSubmit: () => void;
}

export function SellerQnaActionForm({
  cluster,
  fieldLabel,
  draft,
  isSubmitting,
  error,
  onChangeDraft,
  onSubmit,
}: SellerQnaActionFormProps) {
  const actionType = getQnaActionType(cluster.inquiryType);
  const inputId = `qna-value-${cluster.clusterKey}`;
  const noteId = `qna-answer-${cluster.clusterKey}`;
  const errorId = `qna-error-${cluster.clusterKey}`;

  return (
    <div className="grid gap-3 rounded-xl border border-(--line) bg-(--field) p-4">
      {actionType === "set_size" && (
        <div className="grid gap-1.5">
          <label htmlFor={inputId} className="text-xs font-bold text-(--brand)">
            {fieldLabel} 확정 값 입력
          </label>
          <input
            id={inputId}
            type="text"
            value={draft.resolvedValue}
            onChange={(event) => onChangeDraft({ resolvedValue: event.target.value })}
            placeholder="예: 42cm 또는 38"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            className="h-10 rounded-[10px] border border-(--line) bg-white px-3 text-sm font-bold outline-none focus:border-(--brand)"
          />
        </div>
      )}

      {actionType === "set_ingredient" && (
        <div className="grid gap-1.5">
          <span className="text-xs font-bold text-(--brand)">
            {fieldLabel} 포함 여부 선택
          </span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="원료 포함 여부 선택">
            {INGREDIENT_OPTIONS.map((option) => {
              const selected = draft.ingredientConfirmStatus === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChangeDraft({ ingredientConfirmStatus: option.value })}
                  className={`cursor-pointer rounded-[10px] border px-3.5 py-2 text-xs font-bold transition ${
                    selected
                      ? "border-(--brand) bg-(--brand) text-white"
                      : "border-(--line) bg-white text-(--brand) hover:bg-(--chip)"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {actionType === "set_measure_basis" && (
        <div className="grid gap-1.5">
          <span className="text-xs font-bold text-(--brand)">{fieldLabel} 선택</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="측정 기준 선택">
            {MEASURE_BASIS_OPTIONS.map((option) => {
              const selected = draft.measureBasis === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChangeDraft({ measureBasis: option.value })}
                  className={`cursor-pointer rounded-[10px] border px-3.5 py-2 text-xs font-bold transition ${
                    selected
                      ? "border-(--brand) bg-(--brand) text-white"
                      : "border-(--line) bg-white text-(--brand) hover:bg-(--chip)"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-1.5">
        <label htmlFor={noteId} className="text-xs text-(--sub)">
          {actionType === "reply_only"
            ? "고객 답변 내용 (필수)"
            : "추가 안내 문구 (선택 · 비워 두면 확정 값으로 자동 생성)"}
        </label>
        <textarea
          id={noteId}
          rows={actionType === "reply_only" ? 3 : 2}
          value={draft.answerText}
          onChange={(event) => onChangeDraft({ answerText: event.target.value })}
          placeholder={
            actionType === "reply_only"
              ? "보호자에게 전달할 정확한 안내를 입력해 주세요."
              : "보호자에게 함께 전달할 안내가 있으면 입력해 주세요."
          }
          className="rounded-[10px] border border-(--line) bg-white px-3 py-2 text-sm outline-none focus:border-(--brand)"
        />
      </div>

      <ErrorText id={errorId}>{error}</ErrorText>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={onSubmit}
          className="cursor-pointer rounded-[12px] bg-(--brand) px-4 py-2.5 text-sm font-bold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting
            ? "반영 중..."
            : actionType === "reply_only"
              ? "일괄 답변 등록"
              : "상품 정보 반영 및 일괄 답변"}
        </button>
      </div>
    </div>
  );
}
