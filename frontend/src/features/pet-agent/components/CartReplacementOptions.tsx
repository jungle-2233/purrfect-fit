import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { won } from "@/entities/cart/cart";
import type { SoldOutCartOption } from "../cartStock";
import { recheckReplacement, type ReplacementSession } from "../recheckReplacement";
import type { Replacement, ReplacementConfirmation } from "../types";

export type ReplacementCandidate = {
  productId: string;
  optionId: string;
  label: string;
  unitPrice: number;
  verdict: "recommended" | "excluded" | "needs_check";
  reason: string;
};

export function CartReplacementOptions({ original, candidates, session, onConfirm }: {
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
      <p className="font-semibold">{original.label}</p>
      <ul className="space-y-2">
        {candidates.map(candidate => (
          <li key={candidate.optionId} className="rounded-xl border border-surface-border px-3 py-2">
            <p>{candidate.label} · {won(candidate.unitPrice)}</p>
            <p className="text-foreground-muted">
              {candidate.verdict === "excluded" ? "제외 · " : candidate.verdict === "needs_check" ? "확인 필요 · " : ""}{candidate.reason}
            </p>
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

/** 에이전트 카드의 교체안 확인은 대화 조회, 승인은 화면의 제안을 담은 턴이다. */
export function StockReplacementOptions({ name, unitPrice, quantity, offer, busy, refresh, approve }: {
  name: string;
  unitPrice: number;
  quantity: number;
  offer?: Replacement;
  busy: boolean;
  refresh: () => Promise<void>;
  approve: (confirmation: ReplacementConfirmation) => void;
}) {
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const offerRevision = offer?.offerRevision;

  async function check() {
    setOpen(true);
    setChecking(true);
    setError("");
    try {
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "교체안을 다시 확인하지 못했어요.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <section aria-label={`${name} 대체 후보`} className="space-y-2">
      <button type="button" disabled={busy || checking} className="mt-1 text-brand underline"
        onClick={() => void check()}>교체안 확인</button>
      {open && (
        <section aria-label="장바구니 교체 확인" aria-busy={checking} className="space-y-2 rounded-xl bg-white/70 px-3 py-2">
          {checking ? <p role="status">최신 교체 조건 확인 중…</p> : error ? <p role="alert" className="text-danger">{error}</p> : <>
            <p>{name}{offer?.optionName ? ` (${offer.optionName})` : ""} {quantity}개</p>
            <p>개당 {won(unitPrice)} · 상품 합계 {won(unitPrice * quantity)}</p>
            {!offerRevision && <p role="status">이전 제안은 승인할 수 없어요. 대화에서 새 교체안을 요청해 주세요.</p>}
          </>}
          <div className="flex gap-3">
            <button type="button" className="underline" onClick={() => setOpen(false)}>취소</button>
            {offer && offerRevision && !checking && !error && (
              <button type="button" disabled={busy} className="font-semibold text-brand disabled:text-foreground-muted" onClick={() => approve({
                offerRevision, sourceProductId: offer.sourceProductId, sourceOptionId: offer.sourceOptionId,
                productId: offer.productId, optionId: offer.optionId, quantity: offer.quantity, unitPrice: offer.unitPrice,
              })}>교체 승인</button>
            )}
          </div>
        </section>
      )}
    </section>
  );
}
