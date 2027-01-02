"use client";

import { useState } from "react";
import { Card } from "@/components/Card";
import { useSellerOrders, type SellerOrderTab } from "../hooks/useSellerOrders";
import { formatShipment, SELLER_ORDERS_PAGE_META } from "../ordersConstants";
import type { SellerOrder, ShipmentSelector } from "../ordersTypes";
import { DelayNoticeDialog } from "./DelayNoticeDialog";
import { OrderDetailDialog } from "./OrderDetailDialog";
import { SellerFrame } from "./SellerFrame";
import { SellerOrderConfirmDialog } from "./SellerOrderConfirmDialog";
import { SellerOrdersSkeleton } from "./SellerOrdersSkeleton";
import { SellerOrdersTableRow } from "./SellerOrdersTableRow";

const ORDER_TABS: { value: SellerOrderTab; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "new", label: "신규 주문" },
  { value: "preparing", label: "배송 준비" },
  { value: "shipping", label: "배송 중" },
  { value: "delivered", label: "배송 완료" },
];

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}

function OrdersPagination({
  page,
  totalPages,
  onChangePage,
}: {
  page: number;
  totalPages: number;
  onChangePage: (next: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="주문 목록 페이지" className="mt-4 flex items-center justify-center gap-1.5">
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onChangePage(Math.max(1, page - 1))}
        className="h-8 cursor-pointer rounded-lg border border-(--line) bg-white px-3 text-xs font-bold text-(--sub) hover:border-(--brand) disabled:cursor-not-allowed disabled:opacity-40"
      >
        이전
      </button>
      {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
        <button
          key={pageNum}
          type="button"
          aria-current={page === pageNum ? "page" : undefined}
          onClick={() => onChangePage(pageNum)}
          className={`h-8 min-w-8 cursor-pointer rounded-lg px-2 text-xs font-bold ${
            page === pageNum
              ? "bg-(--brand) text-white"
              : "border border-(--line) bg-white text-(--sub) hover:border-(--brand)"
          }`}
        >
          {pageNum}
        </button>
      ))}
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onChangePage(Math.min(totalPages, page + 1))}
        className="h-8 cursor-pointer rounded-lg border border-(--line) bg-white px-3 text-xs font-bold text-(--sub) hover:border-(--brand) disabled:cursor-not-allowed disabled:opacity-40"
      >
        다음
      </button>
    </nav>
  );
}

function OrdersFilterBar({
  statusTab,
  counts,
  query,
  onChangeTab,
  onChangeQuery,
}: {
  statusTab: SellerOrderTab;
  counts: Record<SellerOrderTab, number>;
  query: string;
  onChangeTab: (next: SellerOrderTab) => void;
  onChangeQuery: (next: string) => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="주문 상태 필터">
        {ORDER_TABS.map((tab) => {
          const active = statusTab === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChangeTab(tab.value)}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? "bg-(--brand) text-white"
                  : "bg-(--field) text-(--sub) hover:bg-(--chip) hover:text-(--brand)"
              }`}
            >
              {tab.label} ({counts[tab.value]})
            </button>
          );
        })}
      </div>
      <input
        type="search"
        value={query}
        onChange={(e) => onChangeQuery(e.target.value)}
        aria-label="주문 검색"
        placeholder="주문번호·수령인·연락처·상품명·송장번호"
        className="h-9 w-full rounded-lg border border-(--line) bg-(--field) px-3 text-sm outline-none focus:border-(--brand) sm:w-72"
      />
    </div>
  );
}

export function SellerOrdersPage() {
  const ordersState = useSellerOrders();
  const [selectedOrder, setSelectedOrder] = useState<SellerOrder | null>(null);
  const [delayOrder, setDelayOrder] = useState<SellerOrder | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  if (ordersState.loading) {
    return (
      <SellerFrame
        {...SELLER_ORDERS_PAGE_META}
        storeName={ordersState.storeName}
        badges={ordersState.badges}
        activeHref="/seller/orders"
      >
        <SellerOrdersSkeleton />
      </SellerFrame>
    );
  }

  if (ordersState.loadError && !ordersState.actionMessage) {
    return (
      <SellerFrame
        {...SELLER_ORDERS_PAGE_META}
        storeName={ordersState.storeName}
        badges={ordersState.badges}
        activeHref="/seller/orders"
      >
        <section
          role="alert"
          className="grid justify-items-start gap-3 rounded-2xl border border-(--line) bg-white p-6"
        >
          <h2 className="text-lg font-bold text-(--danger)">주문 목록을 불러오지 못했어요</h2>
          <p className="text-sm text-(--sub)">{ordersState.loadError}</p>
          <button
            type="button"
            onClick={ordersState.reloadOrders}
            className="cursor-pointer rounded-xl bg-(--brand) px-4 py-2 text-sm font-bold text-white"
          >
            다시 시도
          </button>
        </section>
      </SellerFrame>
    );
  }

  const cardTitle = ordersState.debouncedQuery
    ? `주문 내역 (검색 결과 ${ordersState.totalCount}건 / 전체 ${ordersState.counts.all}건)`
    : `주문 내역 (${ordersState.totalCount}건)`;

  const requestShip = (order: SellerOrder, carrier: string, trackingNumber: string) => {
    setPendingConfirm({
      title: "발송 처리할까요?",
      description: `${order.orderCode}\n${carrier} · ${trackingNumber}\n\n발송 후에는 상태를 되돌릴 수 없고, 송장번호 수정만 가능합니다.`,
      confirmLabel: "발송 처리",
      onConfirm: () => { void ordersState.handleShipOrder(order.orderId, carrier, trackingNumber); },
    });
  };

  const requestDeliver = (order: SellerOrder, shipment: ShipmentSelector) => {
    setPendingConfirm({
      title: "배송 완료로 처리할까요?",
      description: `${order.orderCode}\n${formatShipment(shipment)}\n\n이 배송 건만 완료 처리됩니다. 처리 후에는 상태를 되돌리거나 송장번호를 수정할 수 없습니다.`,
      confirmLabel: "배송 완료",
      onConfirm: () => { void ordersState.handleDeliverOrder(order.orderId, shipment); },
    });
  };

  return (
    <SellerFrame
      {...SELLER_ORDERS_PAGE_META}
      storeName={ordersState.storeName}
      badges={ordersState.badges}
      activeHref="/seller/orders"
    >
      <Card title={cardTitle}>
        <OrdersFilterBar
          statusTab={ordersState.statusTab}
          counts={ordersState.counts}
          query={ordersState.query}
          onChangeTab={ordersState.setStatusTab}
          onChangeQuery={ordersState.setQuery}
        />

        {ordersState.actionMessage && (
          <p role="status" className="mb-3 rounded-xl border border-safe bg-safe-soft px-4 py-2.5 text-xs font-bold text-safe">
            {ordersState.actionMessage}
          </p>
        )}

        {ordersState.loadError && (
          <div role="alert" className="mb-3 flex items-center gap-3 rounded-xl border border-(--line) px-4 py-2.5 text-xs">
            <span>주문 목록을 갱신하지 못했어요. {ordersState.loadError}</span>
            <button type="button" onClick={ordersState.reloadOrders} className="shrink-0 font-bold text-(--brand)">
              목록 다시 불러오기
            </button>
          </div>
        )}

        {ordersState.isRefreshing && (
          <p role="status" className="mb-2 text-[11px] text-(--sub)">
            주문 목록을 갱신하고 있어요…
          </p>
        )}

        {ordersState.orders.length === 0 ? (
          <p className="rounded-xl bg-(--field) px-4 py-8 text-center text-sm text-(--sub)">
            조건에 맞는 주문이 없어요.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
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
                  <SellerOrdersTableRow
                    key={order.orderId}
                    order={order}
                    busy={ordersState.busyOrderId !== null || ordersState.isRefreshing || Boolean(ordersState.loadError)}
                    error={ordersState.rowErrors[order.orderId]}
                    onClearError={ordersState.clearRowError}
                    onSetError={ordersState.setRowError}
                    onConfirm={ordersState.handleConfirmOrder}
                    onRequestShip={requestShip}
                    onUpdateTracking={ordersState.handleUpdateTracking}
                    onRequestDeliver={requestDeliver}
                    onOpenDetail={setSelectedOrder} onRequestDelay={setDelayOrder}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        <OrdersPagination
          page={ordersState.page}
          totalPages={ordersState.totalPages}
          onChangePage={ordersState.setPage}
        />
      </Card>

      {selectedOrder && (
        <OrderDetailDialog order={selectedOrder} onClose={() => setSelectedOrder(null)} />
      )}
      {delayOrder && <DelayNoticeDialog order={delayOrder} onSend={ordersState.handleNotifyDelay} onClose={() => setDelayOrder(null)} />}
      {pendingConfirm && (
        <SellerOrderConfirmDialog
          {...pendingConfirm}
          onClose={() => setPendingConfirm(null)}
        />
      )}
    </SellerFrame>
  );
}
