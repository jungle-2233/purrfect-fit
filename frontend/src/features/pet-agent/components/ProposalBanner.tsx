"use client";

import type { ProfileProposal, ProposalScope } from "../types";

interface ProposalBannerProps {
  proposals: ProfileProposal[];
  hasPet: boolean;
  onConfirm: (id: string, scope: ProposalScope) => void;
  onUndoOrReject: (id: string) => void;
}

export function ProposalBanner({
  proposals,
  hasPet,
  onConfirm,
  onUndoOrReject,
}: ProposalBannerProps) {
  const visible = proposals.filter((item) => item.status !== "cancelled");
  if (visible.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="대화 조건 반영 확인"
      className="space-y-2 rounded-2xl border border-surface-border bg-surface p-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-foreground">
          조건 반영 제안 · 확인 (#39)
        </h3>
        <span className="text-[11px] text-foreground-muted">
          안전 조건은 확인 전 확정 저장 금지
        </span>
      </div>

      {visible.map((proposal) => {
        const isPending = proposal.status === "pending_confirm";
        const isSafety = proposal.risk === "safety";
        return (
          <div
            key={proposal.id}
            className={`flex flex-col gap-2 rounded-xl border p-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
              isPending && isSafety
                ? "border-danger/30 bg-danger-soft/70"
                : isPending
                  ? "border-warn/30 bg-warn-soft/70"
                  : "border-safe/30 bg-safe-soft/70"
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    isPending && isSafety
                      ? "bg-danger text-white"
                      : isPending
                        ? "bg-warn text-white"
                        : "bg-safe text-white"
                  }`}
                >
                  {isPending
                    ? isSafety
                      ? "확인 대기 (pending_confirm)"
                      : "적용 확인 대기"
                    : proposal.scope === "profile_save"
                      ? "프로필 반영됨"
                      : "이번만 적용됨"}
                </span>
                <span className="font-semibold text-foreground">{proposal.label}</span>
              </div>
              <p className="mt-1 text-[11px] text-foreground-muted">
                원문 근거: &ldquo;{proposal.sourceQuote}&rdquo;
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {isPending ? (
                <>
                  <button
                    type="button"
                    onClick={() => onConfirm(proposal.id, "session_only")}
                    className="rounded-lg border border-surface-border bg-white px-2.5 py-1 font-medium text-foreground hover:bg-surface-muted"
                  >
                    이번만 적용
                  </button>
                  <button
                    type="button"
                    disabled={!hasPet}
                    onClick={() => onConfirm(proposal.id, "profile_save")}
                    className="rounded-lg bg-brand px-2.5 py-1 font-semibold text-white hover:bg-brand-hover disabled:opacity-40"
                  >
                    확인 후 프로필 저장
                  </button>
                  <button
                    type="button"
                    onClick={() => onUndoOrReject(proposal.id)}
                    className="rounded-lg border border-surface-border bg-surface-muted px-2.5 py-1 text-foreground-muted hover:text-foreground"
                  >
                    거절
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onUndoOrReject(proposal.id)}
                  className="rounded-lg border border-surface-border bg-white px-2.5 py-1 font-medium text-foreground hover:bg-surface-muted"
                >
                  되돌리기
                </button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
