import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { won } from "@/entities/cart/cart";
import type { SoldOutCartOption } from "../cartStock";
import { recheckReplacement, type ReplacementSession } from "../recheckReplacement";

export type ReplacementCandidate = {
  productId: string;
  optionId: string;
  label: string;
  unitPrice: number;
  verdict: "recommended" | "excluded" | "needs_check";
  reason: string;
};

export function CartReplacementOptions({ original, candidates, session, onConfirm, inline }: {
  inline?: boolean;
  original: SoldOutCartOption;
  candidates?: readonly ReplacementCandidate[];
  session?: ReplacementSession;
  onConfirm?: (original: SoldOutCartOption, candidate: ReplacementCandidate) => void;
}) {
  const [selected, setSelected] = useState<ReplacementCandidate>();
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const request = useRef<AbortController | null>(null);
  const pending = candidates?.find(item => item.optionId === selected?.optionId &&
    item.productId === selected.productId && item.unitPrice === selected.unitPrice && item.verdict === "recommended");
  const petId = session?.petId;
  const sessionId = session?.sessionId;
  useEffect(() => () => request.current?.abort(),
    [pending?.optionId, pending?.unitPrice, original.line.quantity, petId, sessionId]);

  async function confirm() {
    if (!pending || !onConfirm || !petId || !sessionId || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    setError("");
    try {
      await recheckReplacement({ petId, sessionId }, pending, controller.signal);
      if (controller.signal.aborted) return;
      onConfirm(original, pending);
      setSelected(undefined);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "교체할 옵션을 다시 판정하지 못했어요.");
      }
    } finally {
      request.current = null;
      setChecking(false);
    }
  }

  if (!candidates?.length) {
    return (
      <Link href={`/products/${encodeURIComponent(original.line.productId)}/alternatives`}
        className="text-brand underline underline-offset-4">
        {original.label} 대체 상품 비교
      </Link>
    );
  }

  return (
    <section aria-label={`${original.label} 대체 후보`} className="space-y-2">
      {!inline && <p className="font-semibold">{original.label}</p>}
      <ul className="space-y-2">
        {candidates.map(candidate => (
          <li key={candidate.optionId} className="rounded-xl border border-surface-border px-3 py-2">
            {!inline && (
              <>
                <p>{candidate.label} · {won(candidate.unitPrice)}</p>
                <p className="text-foreground-muted">
                  {candidate.verdict === "excluded" ? "제외 · " : candidate.verdict === "needs_check" ? "확인 필요 · " : ""}{candidate.reason}
                </p>
              </>
            )}
            {candidate.verdict === "recommended" && (
              <button type="button" disabled={checking} className="mt-1 text-brand underline" onClick={() => {
                setError("");
                setSelected(candidate);
              }}>
                교체안 확인
              </button>
            )}
          </li>
        ))}
      </ul>
      {pending && (
        <section aria-label="장바구니 교체 확인" className="space-y-2 rounded-xl bg-white/70 px-3 py-2">
          <p>{original.label} {original.line.quantity}개를 {pending.label} {original.line.quantity}개로 바꿔 담을까요?</p>
          <p>개당 {won(pending.unitPrice)} · 상품 합계 {won(pending.unitPrice * original.line.quantity)}</p>
          <div className="flex gap-3">
            <button type="button" className="underline" disabled={checking} onClick={() => setSelected(undefined)}>취소</button>
            <button type="button" disabled={checking || !onConfirm || !petId || !sessionId} className="font-semibold text-brand disabled:text-foreground-muted"
              onClick={() => void confirm()}>{checking ? "적합성 확인 중" : "교체 승인"}</button>
          </div>
          {error && <p role="alert" className="text-danger">{error}</p>}
        </section>
      )}
    </section>
  );
}
