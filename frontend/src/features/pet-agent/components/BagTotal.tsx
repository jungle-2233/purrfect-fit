import { ShippingBar } from "@/components/ShippingBar";
import { won } from "@/entities/cart/cart";
import type { PurchaseProduct } from "@/entities/product/api";
import { useBagTotal } from "../hooks/useBagTotal";
import type { ShoppingProduct } from "../types";

/** 이미 담은 금액에 고른 상품을 더해, 무료배송까지 얼마 남았는지 보여 준다. */
export function BagTotal({ chosen, options, picked }: { chosen: ShoppingProduct[]; options: ReadonlyMap<string, string>; picked: PurchaseProduct[] }) {
  const { status, remaining, percent } = useBagTotal(chosen, options, picked);
  if (status !== "ready") {
    return (
      <p role="status" className="px-1 text-[13px] text-foreground-muted">
        {status === "loading" ? "장바구니 금액을 더하고 있어요." : "장바구니 금액을 불러오지 못했어요."}
      </p>
    );
  }
  return (
    <div className="space-y-2 px-1">
      <p className="text-[13px] font-bold text-brand tabular-nums">
        {remaining ? `무료배송까지 ${won(remaining)}` : "무료배송이에요"}
      </p>
      {remaining > 0 && <ShippingBar percent={percent} height="h-1.5" />}
    </div>
  );
}
