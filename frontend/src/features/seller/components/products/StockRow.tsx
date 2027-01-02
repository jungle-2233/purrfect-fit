"use client";

import { useState, type FormEvent } from "react";
import { ErrorText } from "@/components/Card";
import { ApiError } from "@/lib/apiClient";
import { saveStock } from "../../productsApi";
import { parseStock } from "../../productList";
import type { SellerProductOption } from "../../types";
import { InputField, plainButton } from "../place/fields";
import { useSave } from "../place/useSave";
import { SellerStatusBadge } from "../SellerStatusBadge";

/** 옵션 하나의 재고를 보고 고치는 줄 */
export function StockRow({ productId, option, onChanged }: { productId: string; option: SellerProductOption; onChanged: () => void }) {
  const { optionId, name, stock } = option;
  const [draft, setDraft] = useState<string | null>(null);
  // 적기 시작할 때 본 재고. 적는 사이 목록을 다시 받아도 이 값으로 비교해야 그동안의 주문을 덮어쓰지 않는다
  const [seen, setSeen] = useState<number | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const { isSaving, error, setError, save } = useSave();
  const errorId = `stock-${optionId}-error`;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft === null || isSaving) return;
    const next = parseStock(draft);
    if (next === null) return setError("재고는 0부터 100,000까지 숫자로 적어 주세요.");
    save(async () => {
      try {
        await saveStock(productId, optionId, next, seen ?? stock);
        setDraft(null);
        setSeen(null);
        setIsSaved(true);
      } catch (error) {
        // 바뀐 재고를 알려 줬으니 다음 저장은 새로 받은 재고와 비교한다
        if (error instanceof ApiError && error.status === 409) setSeen(null);
        throw error;
      } finally {
        onChanged(); // 그사이 재고가 바뀌어 실패했을 때도 지금 재고를 다시 받는다
      }
    });
  }

  return (
    <li className="border-t border-(--line) py-2.5">
      <form onSubmit={submit} noValidate className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-sm font-bold break-words">{name}</span>
        {stock === 0 && <SellerStatusBadge tone="danger" label="품절" />}
        <div className="w-28">
          <InputField label={`${name} 재고`} hideLabel unit="개" value={draft ?? String(stock)} disabled={isSaving}
            aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}
            onChange={(event) => { setDraft(event.target.value); setSeen(seen ?? stock); setIsSaved(false); setError(undefined); }} />
        </div>
        {/* disabled로 막으면 저장한 뒤 키보드 초점이 사라진다 */}
        <button type="submit" aria-disabled={draft === null || isSaving} aria-label={`${name} 재고 저장`} className={`${plainButton} aria-disabled:cursor-default aria-disabled:opacity-50`}>저장</button>
      </form>
      <p role="status" className="text-right text-xs text-(--sub)">{isSaved && "저장했어요."}</p>
      <ErrorText id={errorId}>{error}</ErrorText>
    </li>
  );
}
