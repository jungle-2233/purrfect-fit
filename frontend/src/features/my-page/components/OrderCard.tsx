import Image from "next/image";
import Link from "next/link";
import { reorderHref } from "../reorder";
import { won } from "@/entities/cart/cart";
import type { Receipt } from "@/entities/order/storage";
import { products } from "@/entities/product/shopProducts";

function OrderItem({ item }: { item: Receipt["items"][number] }) {
  const { productId, option, quantity, name, unitPrice } = item;
  // 예전 주문에는 사진이 저장되어 있지 않아 상품 목록에서 찾는다.
  const product = products.find((product) => product.productId === productId);
  const imageUrl = item.imageUrl ?? product?.imageUrl;
  const imageFit = item.imageFit ?? product?.imageFit;

  return (
    <li className="flex items-center gap-3.5">
      <div className="relative size-12 shrink-0 overflow-hidden rounded-lg border border-(--line) bg-white">
        {imageUrl && (
          <Image unoptimized={/^https?:/.test(imageUrl)} src={imageUrl} alt="" fill sizes="48px" className={imageFit === "contain" ? "object-contain" : "object-cover"} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <Link href={`/products/${encodeURIComponent(productId)}`} className="text-sm font-bold hover:underline">
          {name}
        </Link>
        <p className="text-xs text-(--sub)">
          {option} · {quantity}개 · {won(unitPrice * quantity)}
        </p>
      </div>
      <Link
        href={reorderHref(item, product?.soldOut)}
        aria-label={product?.soldOut ? `${name} 품절, 대체 상품 보기` : `${name} 다시 사기`}
        className="shrink-0 rounded-full border border-(--line) bg-(--field) px-3 py-1.5 text-xs font-bold text-(--brand) hover:border-(--brand)"
      >
        {product?.soldOut ? "품절 · 대체 상품 보기" : "다시 사기"}
      </Link>
    </li>
  );
}

export function OrderCard({ order, isDelivered }: { order: Receipt; isDelivered: boolean }) {
  return (
    <article className="rounded-2xl border border-(--line) bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">
          <time dateTime={order.createdAt}>
            {new Date(order.createdAt).toLocaleDateString("ko-KR", { dateStyle: "long" })}
          </time>{" "}
          주문
        </h2>
        <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${isDelivered ? "bg-(--brand) text-white" : "bg-(--chip) text-(--brand)"}`}>
          {isDelivered ? "배송 완료" : "배송 중"} (예시)
        </span>
      </div>
      <p className="mt-1 text-xs break-all text-(--sub)">주문 번호 {order.id}</p>
      <ul className="mt-4 grid gap-3">
        {order.items.map((item) => (
          <OrderItem key={`${item.productId}:${item.optionId ?? item.option}`} item={item} />
        ))}
      </ul>
      <p className="mt-3 text-right">
        <Link href="/my-page/reviews" className="text-[13px] font-bold text-(--brand) hover:underline">후기 쓰기 ›</Link>
      </p>
      <p className="mt-3 flex flex-wrap items-center justify-between gap-x-3 border-t border-(--line) pt-3">
        <span className="text-[13px] text-(--sub)">테스트 결제 완료 · 배송비 {order.shipping ? won(order.shipping) : "무료"}</span>
        <span className="text-sm font-bold">총 {won(order.total)}</span>
      </p>
    </article>
  );
}
