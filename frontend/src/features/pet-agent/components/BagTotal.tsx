import { won } from "@/entities/cart/cart";
import { useBagTotal } from "../hooks/useBagTotal";
import type { ShoppingProduct } from "../types";

/** 이미 담은 금액에 고른 상품을 더해, 무료배송까지 얼마 남았는지 보여 준다. */
export function BagTotal({ chosen, options }: { chosen: ShoppingProduct[]; options: ReadonlyMap<string, string> }) {
  const { status, inCart, picked, total, remaining, percent } = useBagTotal(chosen, options);
  if (status !== "ready") {
    return (
      <div className="space-y-1 px-1">
        <p className="text-[22px] font-bold tabular-nums">{won(picked)}</p>
        <p role="status" className="text-[13px] text-foreground-muted">
          {status === "loading" ? "장바구니 금액을 더하고 있어요." : "장바구니 금액을 불러오지 못해 고른 상품만 계산했어요."}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2 px-1">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <strong className="text-[22px] tracking-[-0.02em] tabular-nums">{won(total)}</strong>
        <span className="text-[14px] font-bold text-safe tabular-nums">
          {remaining ? `무료배송까지 ${won(remaining)}` : "무료배송이에요"}
        </span>
      </p>
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-border">
        <div className="h-full rounded-full bg-safe transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
      </div>
      {inCart > 0 && picked > 0 && (
        <p className="text-[13px] text-foreground-muted tabular-nums">장바구니 {won(inCart)} + 고른 상품 {won(picked)}</p>
      )}
    </div>
  );
}
