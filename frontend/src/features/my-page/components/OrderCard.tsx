import Link from "next/link";
import { AddToCartButton } from "@/components/AddToCartButton";
import { won } from "@/entities/cart/cart";
import { statusLabel } from "../orders";
import { findProduct } from "../productInfo";
import { reorderHref } from "../reorder";
import type { MyOrder, OrderedItem } from "../types";
import { PurchaseRow, rowAction } from "./PurchaseRow";

type ItemProps = { item: OrderedItem; onReceive: (item: OrderedItem) => void };

function OrderRow({ item, onReceive }: ItemProps) {
  const { productId, name, option, quantity, unitPrice, status, reviewId, imageUrl, isSoldOut } = item;
  // shortcut: 대체 상품 화면은 처음 넣은 예시 상품만 안다, 그 화면이 서버 상품을 쓰면(#373) 이 구분을 지운다
  const href = isSoldOut && !findProduct(productId) ? "/products" : reorderHref(item, isSoldOut);

  return (
    <PurchaseRow
      productId={productId}
      name={name}
      option={option}
      imageUrl={imageUrl}
      info={
        <>
          <p className="font-bold text-(--brand)">{statusLabel(status)}</p>
          <p className="mt-0.5">{quantity}개 · {won(unitPrice * quantity)}</p>
        </>
      }
    >
      {/* 판매자가 보낸 상품만 받았다고 할 수 있다. 서버도 같은 검사를 한다. */}
      {status === "shipping" && (
        <button type="button" aria-haspopup="dialog" aria-label={`${name} 구매확정`} onClick={() => onReceive(item)} className={rowAction}>구매확정</button>
      )}
      {status === "delivered" && reviewId === null && (
        <Link href="/my-page/reviews" aria-label={`${name} 후기 쓰기`} className={rowAction}>후기 쓰기</Link>
      )}
      {/* 품절이면 담거나 살 수 없어 대체 상품을 보여 준다. */}
      {!isSoldOut && <AddToCartButton productId={productId} option={option} name={name} label="장바구니 담기" className={`${rowAction} w-full`} />}
      <Link
        href={href}
        aria-label={isSoldOut ? `${name} 품절, 대체 상품 보기` : `${name} 바로 구매하기`}
        className={rowAction}
      >
        {isSoldOut ? "품절 · 대체 상품" : "바로 구매하기"}
      </Link>
    </PurchaseRow>
  );
}

/** 주문 한 번. 상품 줄은 후기 모음과 같은 모양이다. */
export function OrderCard({ order, onReceive }: { order: MyOrder; onReceive: ItemProps["onReceive"] }) {
  return (
    <article className="rounded-2xl border border-(--line) bg-white px-5 py-4 sm:px-7">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-(--line) py-3">
        <h2 className="text-base font-bold">
          <time dateTime={order.createdAt}>{new Date(order.createdAt).toLocaleDateString("ko-KR", { dateStyle: "long" })}</time> 주문
        </h2>
        <p className="text-xs break-all text-(--sub)">주문 번호 {order.orderId}</p>
      </div>
      <ul className="divide-y divide-(--line)">
        {order.items.map((item) => <OrderRow key={item.id} item={item} onReceive={onReceive} />)}
      </ul>
      <p className="flex flex-wrap items-center justify-between gap-x-3 border-t border-(--line) py-3">
        <span className="text-[13px] text-(--sub)">테스트 결제 완료 · 배송비 {order.shipping ? won(order.shipping) : "무료"}</span>
        <span className="text-sm font-bold">총 {won(order.total)}</span>
      </p>
    </article>
  );
}
