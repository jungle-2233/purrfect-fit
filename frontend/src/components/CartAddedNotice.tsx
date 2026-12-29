import { useState } from "react";
import { FREE_SHIPPING, selectedLines, summarize, won } from "@/entities/cart/cart";
import type { CartLine } from "@/entities/cart/types";
import { useCart } from "@/entities/cart/useCart";
import { productImage } from "@/entities/product/api";
import { useProducts } from "@/entities/product/useProducts";
import { AssetImage } from "./AssetImage";
import { CART_LINK_ID } from "./CartLink";

const EDGE = 12;
const TAIL = 14;

/** 장바구니 아이콘 바로 아래. 헤더가 스크롤로 사라졌거나 없는 화면이면 오른쪽 위에 꼬리 없이 둔다. */
function placeUnderCart() {
  const icon = document.getElementById(CART_LINK_ID)?.getBoundingClientRect();
  if (!icon || icon.bottom <= 0) return { top: EDGE, right: EDGE, tail: null };
  const width = document.documentElement.clientWidth;
  const right = Math.max(EDGE, width - icon.right - EDGE);
  return { top: icon.bottom + TAIL, right, tail: width - right - (icon.left + icon.right) / 2 - TAIL / 2 };
}

/** 장바구니에 담은 뒤 잠깐 뜨는 카드. CartDialog가 하나만 띄우므로 화면에서는 showAdded()를 부른다. */
export function CartAddedNotice({ added, onClose, onOpenCart }: { added: CartLine[]; onClose: () => void; onOpenCart: () => void }) {
  const [{ top, right, tail }] = useState(placeUnderCart);
  const { lines } = useCart();
  // 전에 담은 상품을 불러오지 못해도 방금 담은 상품은 보이게 따로 조회한다.
  const { products, ready, error } = useProducts(added.map(({ productId }) => productId));
  const cart = useProducts(lines.map(({ productId }) => productId));
  const { rows, subtotal: amount } = summarize(added, products);
  const { subtotal, remaining } = summarize(selectedLines(lines), cart.products);
  const first = rows[0];

  return (
    <section aria-label="장바구니 담기 알림" style={{ top, right }}
      className="fixed z-50 w-[min(360px,calc(100vw-24px))] rounded-[26px] bg-white px-5 pt-3 pb-5 text-foreground shadow-[0_24px_50px_rgba(42,33,30,0.18)] ring-1 ring-surface-border">
      {tail !== null && <span aria-hidden style={{ right: tail }} className="absolute -top-[7px] size-3.5 rotate-45 border-t border-l border-surface-border bg-white" />}
      <div className="-mr-3 flex items-center justify-between">
        <p className="text-[17px] font-bold tracking-[-0.01em]">장바구니에 담았어요</p>
        <button type="button" aria-label="담기 알림 닫기" onClick={onClose} className="grid size-11 place-items-center rounded-full text-[22px] text-foreground-muted hover:bg-surface-muted">
          <span aria-hidden>×</span>
        </button>
      </div>
      {!ready && !error && <div aria-hidden className="skeleton-shimmer mt-1.5 h-[72px] rounded-[18px]" />}
      {ready && first && (
        <div className="mt-1.5 flex items-center gap-3.5">
          <AssetImage src={productImage(first.product)} alt="" loading="eager" className="size-[72px] shrink-0 rounded-[18px] bg-surface-muted object-cover" />
          <div className="min-w-0 text-[15px] leading-[1.45]">
            <p className="line-clamp-2 font-semibold wrap-anywhere">{first.product.name}</p>
            <p className="text-foreground-muted">{rows.length > 1 ? `외 ${rows.length - 1}개 상품` : `${first.line.option} · ${first.line.quantity}개`}</p>
            <p className="font-bold tabular-nums">{won(amount)}</p>
          </div>
        </div>
      )}
      {!cart.ready && <div aria-hidden className="skeleton-shimmer mt-4 h-[37px] rounded-[12px]" />}
      {cart.ready && !cart.error && (
        <>
          <p className="mt-4 mb-2 text-[14px] font-semibold text-safe tabular-nums">{remaining ? `무료배송까지 ${won(remaining)}` : "무료배송이에요"}</p>
          <div aria-hidden className="h-2 overflow-hidden rounded-full bg-safe-soft">
            <div className="h-full rounded-full bg-safe" style={{ width: `${Math.min(100, (subtotal / FREE_SHIPPING) * 100)}%` }} />
          </div>
        </>
      )}
      <button type="button" aria-haspopup="dialog" onClick={onOpenCart} className="mt-4 min-h-[50px] w-full rounded-full bg-brand text-[16px] font-bold text-white hover:bg-brand-hover">
        장바구니 보기
      </button>
    </section>
  );
}
