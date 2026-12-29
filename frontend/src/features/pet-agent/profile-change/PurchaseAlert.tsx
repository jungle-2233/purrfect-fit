import { useEffect, useEffectEvent } from "react";
import type { Talk } from "./changesApi";
import type { Purchase, PurchaseCheck } from "./purchaseCheck";
import { usePurchaseCheck } from "./usePurchaseCheck";

const dayOf = (date: string) => {
  const [, month, day] = date.split("-").map(Number);
  return `${month}월 ${day}일에 샀어요`;
};

function PurchaseList({ title, tone, items }: { title: string; tone: string; items: Purchase[] }) {
  if (!items.length) return null;
  return (
    <div className="py-2">
      <h4 className={`w-fit rounded-full px-2.5 py-1 text-[13px] font-bold ${tone}`}>{title}</h4>
      <ul>
        {items.map(({ productId, optionId, name, purchasedOn, reason }) => (
          <li key={`${productId}/${optionId}`} className="border-t border-surface-border py-2 first:border-t-0">
            <p className="text-[15px] font-bold wrap-anywhere">{name ?? "이름을 확인하지 못한 상품"}</p>
            <p className="text-[13px] leading-[1.5] text-foreground-muted">
              {purchasedOn && <><time dateTime={purchasedOn}>{dayOf(purchasedOn)}</time> · </>}{reason}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 문제도, 확인하지 못한 것도 없으면 아무것도 그리지 않는다. 실패는 문제없음과 다르게 알린다. */
export function PurchaseCard({ check, isBusy, onRetry }: { check: PurchaseCheck | "failed" | null; isBusy: boolean; onRetry: () => void }) {
  if (!check) return null;
  if (check !== "failed" && !check.risky.length && !check.unknown.length && !check.uncheckedCount) return null;
  return (
    <section aria-label="지난 구매 확인" className="rounded-2xl bg-white/60 px-4 py-2.5 text-foreground">
      {check === "failed" ? (
        <>
          <p role="alert" className="text-[14px]">지난 구매를 확인하지 못했어요</p>
          <button type="button" disabled={isBusy} onClick={onRetry} className="mt-2 min-h-11 rounded-full bg-surface-muted px-5 text-[14px] font-bold text-brand disabled:opacity-60">
            {isBusy ? "확인하는 중" : "다시 확인"}
          </button>
        </>
      ) : (
        <>
          <h3 className="text-[15px] font-bold">
            {check.risky.length ? "전에 산 먹거리에 알레르기 원료가 들어 있어요" : "전에 산 먹거리를 확인해 주세요"}
          </h3>
          <PurchaseList title="알레르기 원료 있음" tone="bg-danger-soft text-danger" items={check.risky} />
          <PurchaseList title="확인 필요" tone="bg-warn-soft text-warn" items={check.unknown} />
          {check.uncheckedCount > 0 && (
            <p className="text-[13px] leading-[1.5] text-foreground-muted">최근 구매가 많아 {check.uncheckedCount}개는 확인하지 못했어요.</p>
          )}
        </>
      )}
    </section>
  );
}

/** 이번 대화에서 말한 알레르기로 지난 구매를 확인한 카드 */
export function PurchaseAlert({ petId, sessionId, onLoaded }: Talk & { onLoaded?: () => void }) {
  const { check, isBusy, retry } = usePurchaseCheck({ petId, sessionId });
  const announce = useEffectEvent(() => onLoaded?.());
  useEffect(() => {
    if (check) announce();
  }, [check]);
  return <PurchaseCard check={check} isBusy={isBusy} onRetry={retry} />;
}
