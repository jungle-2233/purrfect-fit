import { useState } from "react";
import { summarize } from "@/entities/cart/cart";
import type { CartLine } from "@/entities/cart/types";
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
export function CartAddedNotice({ added, onOpenCart }: { added: CartLine[]; onOpenCart: () => void }) {
  const [{ top, right, tail }] = useState(placeUnderCart);
  const { products, ready, error } = useProducts(added.map(({ productId }) => productId));
  const { rows } = summarize(added, products);
  const first = rows[0];

  return (
    <section aria-label="장바구니 담기 알림" style={{ top, right }}
      className="fixed z-50 flex w-[min(400px,calc(100vw-24px))] items-center gap-3.5 rounded-[26px] bg-white/75 p-3 text-foreground shadow-[0_14px_30px_rgba(92,61,38,0.13)] backdrop-blur-xl">
      {tail !== null && <span aria-hidden style={{ right: tail }} className="absolute -top-[7px] size-3.5 rotate-45 bg-white/75 [clip-path:polygon(0_0,100%_0,0_100%)]" />}
      {first ? <AssetImage src={productImage(first.product)} alt="" loading="eager" className="size-[60px] shrink-0 rounded-[16px] bg-surface-muted object-cover" />
        : !ready && !error && <div aria-hidden className="skeleton-shimmer size-[60px] shrink-0 rounded-[16px]" />}
      <div className="min-w-0 flex-1">
        <p className="font-bold tracking-[-0.01em]">장바구니에 담았어요</p>
        {first && (
          <p className="mt-0.5 flex text-[14px] text-foreground-muted">
            <span className="truncate">{first.product.name}</span>
            <span className="shrink-0 whitespace-pre">{rows.length > 1 ? ` 외 ${rows.length - 1}개` : ` · ${first.line.option}`}</span>
          </p>
        )}
      </div>
      <button type="button" aria-label="장바구니 보기" aria-haspopup="dialog" onClick={onOpenCart} className="min-h-11 shrink-0 rounded-full bg-brand-soft px-[18px] text-[14px] font-bold text-brand hover:opacity-80">
        보기
      </button>
    </section>
  );
}
