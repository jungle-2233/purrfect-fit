import { useContext } from "react";
import { ShoppingReadOnly } from "../shoppingReadOnly";
import { won } from "@/entities/cart/cart";
import { useBagOrder } from "../hooks/useBagOrder";
import type { ShoppingProduct } from "../types";

export function BagOrder({ garment, optionName }: { garment: ShoppingProduct; optionName?: string }) {
  const order = useBagOrder(garment, optionName);
  const readOnly = useContext(ShoppingReadOnly);
  if (!order.foods.length && !order.error && !order.catalogError) return null;

  return (
    <section inert={readOnly} aria-label="사료와 함께 주문" className="space-y-2 rounded-2xl border border-surface-border p-3 text-sm">
      {order.pending ? (
        <>
          <p className="font-bold">{order.pending.add ? "고른 옷을 담고 사료와 함께 주문서로 갈까요?" : "담아 둔 옷과 사료를 함께 주문서로 넘길까요?"}</p>
          <ul className="space-y-1">
            {order.pending.quote.rows.map(({ line, product, amount }) => (
              <li key={line.optionId}>{product.name} ({line.option}) {line.quantity}개 · {won(amount)}</li>
            ))}
          </ul>
          <p className="font-semibold">상품 합계 {won(order.pending.quote.subtotal)} · 배송비 별도</p>
          <div className="flex gap-3">
            <button type="button" disabled={order.checking} onClick={order.cancel} className="underline">취소</button>
            <button type="button" disabled={order.checking} onClick={() => void order.confirm()} className="font-semibold text-brand underline">
              {order.checking ? "확인 중…" : "확인하고 주문서로 이동"}
            </button>
          </div>
        </>
      ) : (
        <>
          {order.foods.length > 1 && (
            <label className="block">
              함께 주문할 사료
              <select value={order.food?.optionId ?? ""} onChange={event => order.setFoodOption(event.target.value)}
                className="mt-1 w-full rounded-lg border border-surface-border bg-white p-2">
                <option value="" disabled>장바구니에서 사료 고르기</option>
                {order.foods.map(({ line, product }) => (
                  <option key={line.optionId} value={line.optionId}>{product.name} ({line.option}) {line.quantity}개</option>
                ))}
              </select>
            </label>
          )}
          {order.foods.length > 0 && (
            <button type="button" disabled={!order.canOpen} onClick={order.open} className="font-semibold text-brand underline disabled:opacity-60">
              사료와 함께 주문 확인
            </button>
          )}
          {order.catalogError && <button type="button" onClick={order.retry} className="underline">상품 다시 불러오기</button>}
        </>
      )}
      {(order.error || order.catalogError) && <p role="alert" className="text-danger">{order.error || order.catalogError}</p>}
    </section>
  );
}
