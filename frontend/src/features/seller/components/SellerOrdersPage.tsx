"use client";

import { useState } from "react";
import { Card, ErrorText } from "@/components/Card";
import { SELLER_CARRIERS, DEFAULT_SELLER_COURIER } from "../constants";
import { formatKoreanDateTime } from "../formatters";
import { useSellerOrders, type SellerOrderTab } from "../hooks/useSellerOrders";
import type { SellerOrder } from "../types";
import { getOrderStatusBadgeProps, OrderDetailDialog } from "./OrderDetailDialog";
import { SellerFrame } from "./SellerFrame";
import { OrdersSkeletonBody, SELLER_PAGE_META } from "./SellerSkeletons";
import { SellerStatusBadge } from "./SellerStatusBadge";

const ORDER_TABS: { value: SellerOrderTab; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "new", label: "신규 주문" },
  { value: "preparing", label: "배송 준비" },
  { value: "shipping", label: "배송 중" },
  { value: "delivered", label: "배송 완료" },
];

function OrderTableRow({
  order,
  busy,
  error,
  onClearError,
  onConfirm,
  onShip,
  onDeliver,
  onOpenDetail,
}: {
  order: SellerOrder;
  busy: boolean;
  error?: string;
  onClearError: (orderId: string) => void;
  onConfirm: (orderId: string) => void;
  onShip: (orderId: string, carrier: string, trackingNumber: string) => Promise<boolean>;
  onDeliver: (orderId: string) => void;
  onOpenDetail: (order: SellerOrder) => void;
}) {
  const [carrier, setCarrier] = useState(order.carrier ?? DEFAULT_SELLER_COURIER);
  const [trackingNumber, setTrackingNumber] = useState(order.trackingNumber ?? "");
  const badge = getOrderStatusBadgeProps(order.status);
  const firstItem = order.items[0];
  const extraCount = order.items.length > 1 ? ` 외 ${order.items.length - 1}건` : "";

  return (
    <tr className="align-middle hover:bg-(--field)/60">
      <td className="px-3 py-3 whitespace-nowrap">
        <p className="text-xs font-bold text-foreground">{order.orderCode}</p>
        <p className="mt-0.5 text-[11px] text-(--sub)">{formatKoreanDateTime(order.createdAt)}</p>
      </td>
      <td className="max-w-[260px] px-3 py-3">
        <p className="truncate text-xs font-bold text-foreground">
          {firstItem ? `${firstItem.name}${extraCount}` : "주문 상품"}
        </p>
        {firstItem && (
          <p className="mt-0.5 truncate text-[11px] text-(--sub)">
            {firstItem.option} × {firstItem.quantity}
          </p>
        )}
      </td>
      <td className="px-3 py-3 whitespace-nowrap">
        <p className="text-xs font-semibold text-foreground">{order.recipientName}</p>
        <p className="mt-0.5 text-[11px] text-(--sub)">{order.phone}</p>
      </td>
      <td className="px-3 py-3 text-right text-xs font-bold whitespace-nowrap text-(--brand)">
        {order.total.toLocaleString("ko-KR")}원
      </td>
      <td className="px-3 py-3 whitespace-nowrap">
        <SellerStatusBadge tone={badge.tone} label={badge.label} />
      </td>
      <td className="px-2.5 py-3">
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {order.status === "new" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onConfirm(order.orderId)}
              className="h-8 cursor-pointer rounded-lg bg-(--brand) px-3 text-xs font-bold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {busy ? "처리 중" : "발주 확인"}
            </button>
          )}
          {order.status === "preparing" && (
            <>
              <select
                aria-label={`${order.orderCode} 택배사`}
                value={carrier}
                onChange={(e) => {
                  setCarrier(e.target.value);
                  onClearError(order.orderId);
                }}
                className="h-8 rounded-lg border border-(--line) bg-white px-2 text-[11px] font-bold outline-none focus:border-(--brand)"
              >
                {SELLER_CARRIERS.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <input
                type="text"
                aria-label={`${order.orderCode} 송장번호`}
                value={trackingNumber}
                onChange={(e) => {
                  setTrackingNumber(e.target.value);
                  onClearError(order.orderId);
                }}
                placeholder="송장번호"
                className="h-8 w-28 rounded-lg border border-(--line) bg-white px-2 text-[11px] font-bold outline-none focus:border-(--brand)"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => onShip(order.orderId, carrier, trackingNumber)}
                className="h-8 cursor-pointer rounded-lg bg-(--brand) px-2.5 text-xs font-bold text-white hover:bg-brand-hover disabled:opacity-50"
              >
                발송
              </button>
            </>
          )}
          {order.status === "shipping" && (
            <>
              <span className="text-[11px] text-(--sub) whitespace-nowrap">
                {order.carrier} {order.trackingNumber}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => onDeliver(order.orderId)}
                className="h-8 cursor-pointer rounded-lg border border-safe bg-white px-2.5 text-xs font-bold text-safe hover:bg-safe-soft disabled:opacity-50"
              >
                배송 완료
              </button>
            </>
          )}
          {order.status === "delivered" && (
            <span className="text-[11px] text-(--sub) whitespace-nowrap">
              {order.carrier} {order.trackingNumber}
            </span>
          )}
          <button
            type="button"
            onClick={() => onOpenDetail(order)}
            className="h-8 cursor-pointer rounded-lg border border-(--line) bg-white px-2.5 text-xs font-bold text-(--brand) hover:bg-(--chip)"
          >
            상세
          </button>
        </div>
        {error && (
          <div className="mt-1 text-right">
            <ErrorText id={`order-error-${order.orderId}`}>{error}</ErrorText>
          </div>
        )}
      </td>
    </tr>
  );
}

export function SellerOrdersPage() {
  const ordersState = useSellerOrders();
  const [selectedOrder, setSelectedOrder] = useState<SellerOrder | null>(null);

  if (ordersState.loading) {
    return (
      <SellerFrame {...SELLER_PAGE_META.orders} storeName={ordersState.storeName} badges={ordersState.badges} activeHref="/seller/orders">
        <OrdersSkeletonBody />
      </SellerFrame>
    );
  }

  if (ordersState.loadError) {
    return (
      <SellerFrame {...SELLER_PAGE_META.orders} storeName={ordersState.storeName} badges={ordersState.badges} activeHref="/seller/orders">
        <section role="alert" className="grid justify-items-start gap-3 rounded-2xl border border-(--line) bg-white p-6">
          <h2 className="text-lg font-bold text-(--danger)">주문 목록을 불러오지 못했어요</h2>
          <p className="text-sm text-(--sub)">{ordersState.loadError}</p>
          <button type="button" onClick={ordersState.retryLoad} className="cursor-pointer rounded-xl bg-(--brand) px-4 py-2 text-sm font-bold text-white">
            다시 시도
          </button>
        </section>
      </SellerFrame>
    );
  }

  return (
    <SellerFrame
      {...SELLER_PAGE_META.orders}
      storeName={ordersState.storeName}
      badges={ordersState.badges}
      activeHref="/seller/orders"
    >
      <Card title={`주문 내역 (${ordersState.orders.length})`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="주문 상태 필터">
            {ORDER_TABS.map((tab) => {
              const active = ordersState.statusTab === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => ordersState.setStatusTab(tab.value)}
                  className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-bold transition ${
                    active ? "bg-(--brand) text-white" : "bg-(--field) text-(--sub) hover:bg-(--chip) hover:text-(--brand)"
                  }`}
                >
                  {tab.label} ({ordersState.counts[tab.value]})
                </button>
              );
            })}
          </div>
          <input
            type="search"
            value={ordersState.query}
            onChange={(e) => ordersState.setQuery(e.target.value)}
            aria-label="주문 검색"
            placeholder="주문번호·수령인·상품명 검색"
            className="h-9 w-full rounded-lg border border-(--line) bg-(--field) px-3 text-sm outline-none focus:border-(--brand) sm:w-64"
          />
        </div>

        {ordersState.actionMessage && (
          <p role="status" className="mb-3 rounded-xl border border-safe bg-safe-soft px-4 py-2.5 text-xs font-bold text-safe">
            {ordersState.actionMessage}
          </p>
        )}

        {ordersState.orders.length === 0 ? (
          <p className="rounded-xl bg-(--field) px-4 py-8 text-center text-sm text-(--sub)">
            조건에 맞는 주문이 없어요.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-(--line) bg-(--field) text-(--sub)">
                  <th className="px-3 py-2.5 font-bold">주문번호 / 일시</th>
                  <th className="px-3 py-2.5 font-bold">주문 상품</th>
                  <th className="px-3 py-2.5 font-bold">수령인</th>
                  <th className="px-3 py-2.5 text-right font-bold">결제금액</th>
                  <th className="px-3 py-2.5 font-bold">상태</th>
                  <th className="px-3 py-2.5 text-right font-bold">발송 · 처리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--line)">
                {ordersState.orders.map((order) => (
                  <OrderTableRow
                    key={order.orderId}
                    order={order}
                    busy={ordersState.busyOrderId === order.orderId}
                    error={ordersState.rowErrors[order.orderId]}
                    onClearError={ordersState.clearRowError}
                    onConfirm={ordersState.handleConfirmOrder}
                    onShip={ordersState.handleShipOrder}
                    onDeliver={ordersState.handleDeliverOrder}
                    onOpenDetail={setSelectedOrder}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selectedOrder && (
        <OrderDetailDialog order={selectedOrder} onClose={() => setSelectedOrder(null)} />
      )}
    </SellerFrame>
  );
}
