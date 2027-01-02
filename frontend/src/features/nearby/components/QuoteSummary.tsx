import { won, type Quote } from "../quote";

export function QuoteSummary({ quote, pending, onContinue, hospital = false }: {
  hospital?: boolean; quote: Quote | null; pending: boolean; onContinue: () => void;
}) {
  const summary = quote?.nights != null ? `${quote.nights}박` :
    quote?.durationMinutes != null ? `약 ${quote.durationMinutes}분` : null;
  return (
    <>
      <div className="grid gap-3 border-t border-surface-border pt-4 text-sm" aria-live="polite">
        {quote?.estimatedPrice === null && <p>{quote.unavailableMessage || "선택한 조건으로 견적을 계산할 수 없어요."}</p>}
        {!hospital && quote?.basePrice != null && (
          <dl className="grid gap-2">
            <div className="flex justify-between gap-3"><dt>기본 요금</dt><dd>{won(quote.basePrice)}</dd></div>
            {quote.options.map((option) => <div className="flex justify-between gap-3" key={option.optionId}>
              <dt>{option.name}</dt><dd className="shrink-0">{won(option.amount)}</dd>
            </div>)}
          </dl>
        )}
        {!hospital && !!quote?.onSiteFeeNotes.length && <div className="rounded-xl bg-surface-muted p-3">
          <p className="font-bold">현장 확인 비용 · 예상 합계에서 제외</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {quote.onSiteFeeNotes.map((note, index) => <li key={index}>{note}</li>)}
          </ul>
        </div>}
        <p className="text-xs text-foreground-muted">견적 조회는 예약 가능 여부를 확인하거나 자리를 확보하지 않아요.</p>
      </div>
      <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex items-center justify-between gap-3 border-t border-surface-border bg-surface px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:m-0 md:border-0 md:p-0"
        aria-live="polite">
        <div className="min-w-0">
          <p className="text-xs text-foreground-muted">{hospital ? "진료비" : "예상 요금"}{summary && ` · ${summary}`}</p>
          <p className="text-lg font-bold text-brand">{hospital ? "진료 후 결정" : quote?.estimatedPrice != null ? won(quote.estimatedPrice) : "—"}</p>
        </div>
        {quote?.estimatedPrice != null ? (
          <button type="button" onClick={onContinue}
            className="min-h-12 shrink-0 rounded-xl bg-brand px-4 text-sm font-bold text-white hover:bg-brand-hover">
            이용 조건 확인
          </button>
        ) : <button type="submit" disabled={pending}
          className="min-h-12 shrink-0 rounded-xl bg-brand px-4 text-sm font-bold text-white hover:bg-brand-hover disabled:opacity-60">
          {pending ? "견적 조회 중…" : "견적 확인"}
        </button>}
      </div>
    </>
  );
}
