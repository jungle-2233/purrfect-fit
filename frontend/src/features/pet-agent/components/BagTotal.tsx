import { ShippingBar } from "@/components/ShippingBar";
import { won } from "@/entities/cart/cart";
import { useBagTotal } from "../hooks/useBagTotal";
import type { ShoppingProduct } from "../types";

/** 이미 담은 금액에 고른 상품을 더해, 무료배송까지 얼마 남았는지 보여 준다. */
export function BagTotal({ chosen, options }: { chosen: ShoppingProduct[]; options: ReadonlyMap<string, string> }) {
  const { status, inCart, picked, total, remaining, percent } = useBagTotal(chosen, options);
  if (status !== "ready") {
    return (
      <div className="space-y-1 px-1">
        <p className="text-[18px] font-bold tabular-nums">{won(picked)}</p>
        <p role="status" className="text-[13px] text-foreground-muted">
          {status === "loading" ? "장바구니 금액을 더하고 있어요." : "장바구니 금액을 불러오지 못해 고른 상품만 계산했어요."}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2 px-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <strong className="text-[18px] leading-[1.2] tracking-[-0.02em] tabular-nums">{won(total)}</strong>
        {remaining
          ? <span className="text-[13px] font-bold text-brand tabular-nums">무료배송까지 {won(remaining)}</span>
          : <span className="rounded-full bg-white/70 px-2.5 py-1 text-[13px] font-bold text-brand">무료배송이에요</span>}
      </div>
      {remaining > 0 && <ShippingBar percent={percent} height="h-1.5" />}
      {inCart > 0 && (
        <p className="text-[13px] text-foreground-muted tabular-nums">
          {picked ? `장바구니 ${won(inCart)} + 고른 상품 ${won(picked)}` : "장바구니에 담긴 금액"}
        </p>
      )}
    </div>
  );
}
