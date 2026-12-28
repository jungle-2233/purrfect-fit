"use client";

import { useEffect, useRef } from "react";
import { formatOrderDateTime, getOrderStatusBadgeProps } from "../ordersConstants";
import type { SellerOrder } from "../ordersTypes";
import { SellerStatusBadge } from "./SellerStatusBadge";

interface Props {
  order: SellerOrder;
  onClose: () => void;
}

export function OrderDetailDialog({ order, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const badge = getOrderStatusBadgeProps(order.status);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="order-detail-title"
      onClose={onClose}
      className="m-auto max-h-[92dvh] w-[min(640px,94vw)] max-w-none overflow-y-auto rounded-[20px] bg-white p-6 text-foreground shadow-2xl backdrop:bg-foreground/40 backdrop:backdrop-blur-md sm:p-8"
    >
      <div className="flex items-center justify-between border-b-2 border-(--brand) pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="order-detail-title" className="text-lg font-bold">
            주문 상세 · {order.orderCode}
          </h2>
          <SellerStatusBadge tone={badge.tone} label={badge.label} />
        </div>
        <button
          type="button"
          aria-label="주문 상세 닫기"
          onClick={() => ref.current?.close()}
          className="size-9 cursor-pointer rounded-full text-xl hover:bg-(--field)"
        >
          ✕
        </button>
      </div>

      <div className="mt-5 grid gap-4 text-xs">
        {order.isPartialStoreOrder && (
          <p className="rounded-xl bg-warn-soft px-4 py-2.5 font-bold text-warn">
            다른 스토어 상품이 함께 주문된 건으로, 내 스토어 상품 금액만 표시됩니다. (배송비 별도)
          </p>
        )}

        <section className="grid gap-2 rounded-xl border border-(--line) bg-(--field) p-4">
          <h3 className="text-sm font-bold">배송지 · 수령인 정보</h3>
          <dl className="grid gap-1.5 sm:grid-cols-2">
            <div>
              <dt className="text-(--sub)">수령인</dt>
              <dd className="font-bold">
                {order.recipientName} ({order.phone})
              </dd>
            </div>
            <div>
              <dt className="text-(--sub)">결제 수단</dt>
              <dd className="font-bold">{order.paymentMethod}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-(--sub)">주소</dt>
              <dd className="font-bold">
                ({order.postalCode}) {order.address} {order.addressDetail ?? ""}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-(--sub)">배송 요청사항</dt>
              <dd className="font-bold">{order.deliveryRequest || "없음"}</dd>
            </div>
          </dl>
        </section>

        <section className="grid gap-2 rounded-xl border border-(--line) p-4">
          <h3 className="text-sm font-bold">주문 상품 ({order.items.length}건)</h3>
          <ul className="divide-y divide-(--line)">
            {order.items.map((item) => {
              const itemBadge = getOrderStatusBadgeProps(item.status);
              return (
                <li key={item.orderItemId} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0 grid gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-bold">{item.name}</p>
                      <SellerStatusBadge tone={itemBadge.tone} label={itemBadge.label} />
                    </div>
                    <p className="text-(--sub)">
                      옵션: {item.option} · {item.quantity}개
                    </p>
                    {item.carrier && item.trackingNumber && (
                      <p className="text-[11px] text-(--sub)">
                        송장: {item.carrier} · {item.trackingNumber}
                      </p>
                    )}
                    <p className="text-[11px] text-(--sub)">
                      확인 {formatOrderDateTime(item.confirmedAt)} · 발송{" "}
                      {formatOrderDateTime(item.shippedAt)} · 완료{" "}
                      {formatOrderDateTime(item.deliveredAt)}
                    </p>
                  </div>
                  <strong className="shrink-0">
                    {(item.unitPrice * item.quantity).toLocaleString("ko-KR")}원
                  </strong>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap justify-between gap-2 border-t border-(--line) pt-2 text-(--sub)">
            <span>
              {order.isPartialStoreOrder
                ? `내 스토어 상품 ${order.subtotal.toLocaleString("ko-KR")}원 (배송비 별도)`
                : `상품 ${order.subtotal.toLocaleString("ko-KR")}원 + 배송비 ${order.shipping.toLocaleString("ko-KR")}원`}
            </span>
            <strong className="text-sm text-foreground">
              {order.isPartialStoreOrder ? "내 스토어 합계" : "총 결제금액"}{" "}
              {order.total.toLocaleString("ko-KR")}원
            </strong>
          </div>
        </section>

        <section className="grid gap-2 rounded-xl border border-(--line) bg-(--field) p-4">
          <h3 className="text-sm font-bold">배송 · 처리 이력</h3>
          <dl className="grid gap-1.5 sm:grid-cols-2">
            <div>
              <dt className="text-(--sub)">대표 택배사 / 송장번호</dt>
              <dd className="font-bold">
                {order.carrier && order.trackingNumber
                  ? `${order.carrier} · ${order.trackingNumber}`
                  : "미입력"}
              </dd>
            </div>
            <div>
              <dt className="text-(--sub)">주문 일시</dt>
              <dd className="font-bold">{formatOrderDateTime(order.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-(--sub)">발주 확인</dt>
              <dd className="font-bold">{formatOrderDateTime(order.confirmedAt)}</dd>
            </div>
            <div>
              <dt className="text-(--sub)">발송 / 배송 완료</dt>
              <dd className="font-bold">
                {formatOrderDateTime(order.shippedAt)} / {formatOrderDateTime(order.deliveredAt)}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </dialog>
  );
}
