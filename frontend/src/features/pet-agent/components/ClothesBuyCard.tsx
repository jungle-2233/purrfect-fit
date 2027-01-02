import Link from "next/link";
import { HeartIcon } from "@/components/HeartIcon";
import { ShippingBar } from "@/components/ShippingBar";
import { usePurchase } from "@/components/usePurchase";
import { FREE_SHIPPING, won } from "@/entities/cart/cart";
import type { ProductOption, PurchaseProduct } from "@/entities/product/api";
import { useWishlist } from "@/entities/product/useWishlist";
import { bagTotal } from "../bag";
import { useBagTotal } from "../hooks/useBagTotal";

const NO_OPTIONS = new Map<string, string>();
const PILL = "flex min-h-12 w-full items-center justify-center rounded-full px-5 text-[15px] font-bold transition disabled:opacity-60";
const STEP = "grid size-11 place-items-center rounded-full text-[18px] hover:bg-surface-muted disabled:opacity-30 disabled:hover:bg-transparent";

/** 이미 담은 금액에 이 상품을 더해 무료배송까지 남은 금액. 장바구니를 다 읽기 전에는 보여 주지 않는다. */
function FreeShipping({ amount }: { amount: number }) {
  const { status, inCart } = useBagTotal([], NO_OPTIONS);
  if (status !== "ready") return null;
  const { remaining, percent } = bagTotal(inCart, [{ price: amount }], FREE_SHIPPING);
  if (!remaining) return <p className="text-[13px] font-bold text-safe">함께 주문하면 무료배송이에요</p>;
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-bold text-safe tabular-nums">함께 주문하면 무료배송까지 {won(remaining)}</p>
      <ShippingBar percent={percent} />
    </div>
  );
}

/** 옷 상세 첫 화면의 가격, 수량, 담기 */
export function ClothesBuyCard({ item, option, needsColor }: { item: PurchaseProduct; option?: ProductOption; needsColor: boolean }) {
  const { liked, toggle } = useWishlist(item.productId);
  const { quantity, changeQuantity, amount, total, available, canAdd, addToCart, error } = usePurchase(item, option);
  const isSized = item.option === "사이즈";
  const ask = needsColor ? "색상과 사이즈를 골라 주세요" : isSized ? "사이즈를 골라 주세요" : "옵션을 골라 주세요";

  return (
    <section aria-label="구매" className="space-y-[18px] rounded-[28px] bg-white p-6">
      <div className="flex items-center justify-between gap-3">
        <p aria-live="polite" className="text-[28px] font-extrabold tracking-[-0.02em] tabular-nums">{total}</p>
        <button type="button" aria-label="찜하기" aria-pressed={liked} onClick={toggle}
          className="grid size-12 shrink-0 place-items-center rounded-full bg-surface-muted hover:bg-brand-soft">
          <HeartIcon filled={liked} />
        </button>
      </div>
      {item.soldOut ? (
        <>
          <p className="text-[14px] text-foreground-muted">지금은 품절이라 살 수 없어요.</p>
          <Link href={`/products/${item.productId}/alternatives`} className={`${PILL} bg-brand text-white hover:bg-brand-hover`}>비슷한 상품 보기</Link>
        </>
      ) : (
        <>
          {option && (
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-[14px] break-keep wrap-anywhere">
                <b>{option.name}{isSized && " 사이즈"}</b>
                <span className="block text-[13px] text-foreground-muted">재고 {option.stock}개{option.extraPrice > 0 && ` · 추가금 ${won(option.extraPrice)}`}</span>
              </p>
              <div role="group" aria-label="구매 수량" className="flex shrink-0 items-center rounded-full border border-surface-border">
                <button type="button" aria-label="수량 줄이기" disabled={quantity <= 1} onClick={() => changeQuantity(-1)} className={STEP}>−</button>
                <span aria-live="polite" className="min-w-6 text-center text-[15px] font-bold tabular-nums">{quantity}</span>
                <button type="button" aria-label="수량 늘리기" disabled={!available || quantity >= option.stock} onClick={() => changeQuantity(1)} className={STEP}>+</button>
              </div>
            </div>
          )}
          {option && <FreeShipping amount={amount} />}
          <div className="space-y-2">
            <button type="button" disabled={!canAdd} onClick={addToCart} className={`${PILL} min-h-[52px] bg-brand text-white enabled:hover:bg-brand-hover`}>
              {!option ? ask : isSized ? `${option.name} 사이즈 담기` : "장바구니에 담기"}
            </button>
            {available && option && (
              <Link href={{ pathname: "/order", query: { product: item.productId, optionId: option.optionId, quantity } }}
                className={`${PILL} bg-surface-muted text-foreground hover:bg-brand-soft`}>바로 구매</Link>
            )}
          </div>
        </>
      )}
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <p className="text-[13px] leading-[1.5] break-keep text-foreground-muted">배송비 3,000원 · 받고 7일 안에 반품할 수 있어요</p>
    </section>
  );
}
