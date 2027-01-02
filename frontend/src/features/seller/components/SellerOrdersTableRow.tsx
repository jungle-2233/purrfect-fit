"use client";

import { useState } from "react";
import { ErrorText } from "@/components/Card";
import { shortDay } from "../delayNotice";
import {
  DEFAULT_SELLER_COURIER,
  SELLER_CARRIERS,
  formatOrderDateTime,
  formatShipment,
  getOrderStatusBadgeProps,
  listShippingShipments,
  validateTrackingInput,
} from "../ordersConstants";
import type { SellerOrder, ShipmentSelector } from "../ordersTypes";
import { SellerStatusBadge } from "./SellerStatusBadge";

interface Props {
  order: SellerOrder;
  busy: boolean;
  error?: string;
  onClearError: (orderId: string) => void;
  onSetError: (orderId: string, message: string) => void;
  onConfirm: (orderId: string) => Promise<boolean>;
  onRequestShip: (order: SellerOrder, carrier: string, trackingNumber: string) => void;
  onUpdateTracking: (
    orderId: string, shipment: ShipmentSelector, carrier: string, trackingNumber: string,
  ) => Promise<boolean>;
  onRequestDeliver: (order: SellerOrder, shipment: ShipmentSelector) => void;
  onOpenDetail: (order: SellerOrder) => void;
  onRequestDelay: (order: SellerOrder) => void;
}

function TrackingInputs({
  orderCode,
  carrier,
  trackingNumber,
  onCarrierChange,
  onTrackingChange,
}: {
  orderCode: string;
  carrier: string;
  trackingNumber: string;
  onCarrierChange: (value: string) => void;
  onTrackingChange: (value: string) => void;
}) {
  return (
    <>
      <select
        aria-label={`${orderCode} 택배사`}
        value={carrier}
        onChange={(e) => onCarrierChange(e.target.value)}
        className="h-8 w-[112px] shrink-0 rounded-lg border border-(--line) bg-white px-2 text-[11px] font-bold outline-none focus:border-(--brand)"
      >
        {SELLER_CARRIERS.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <input
        type="text"
        inputMode="numeric"
        maxLength={20}
        aria-label={`${orderCode} 송장번호`}
        value={trackingNumber}
        onChange={(e) => onTrackingChange(e.target.value)}
        placeholder="송장번호"
        className="h-8 w-[118px] shrink-0 rounded-lg border border-(--line) bg-white px-2 text-[11px] font-bold outline-none focus:border-(--brand)"
      />
    </>
  );
}

function DelayAction({ order, busy, onRequest }: { order: SellerOrder; busy: boolean; onRequest: (order: SellerOrder) => void }) {
  const { orderCode, delayedUntil } = order;
  const label = delayedUntil ? "날짜 다시 알리기" : "발송 지연 알리기";
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {delayedUntil && <span className="text-[11px] text-(--sub)">지연 안내 보냄 · {shortDay(delayedUntil)} 발송 예정</span>}
      <button type="button" disabled={busy} aria-label={`${orderCode} ${label}`} onClick={() => onRequest(order)} className="h-8 shrink-0 cursor-pointer rounded-lg border border-(--line) bg-white px-2.5 text-xs font-bold text-(--sub) hover:border-(--brand) disabled:opacity-50">
        {label}
      </button>
    </div>
  );
}

export function SellerOrdersTableRow({
  order,
  busy,
  error,
  onClearError,
  onSetError,
  onConfirm,
  onRequestShip,
  onUpdateTracking,
  onRequestDeliver,
  onOpenDetail, onRequestDelay,
}: Props) {
  const shipments = listShippingShipments(order.items);
  const [carrier, setCarrier] = useState<string>(DEFAULT_SELLER_COURIER);
  const [trackingNumber, setTrackingNumber] = useState("");
  const [editingShipmentKey, setEditingShipmentKey] = useState<string | null>(null);
  const [editCarrier, setEditCarrier] = useState<string>(DEFAULT_SELLER_COURIER);
  const [editTracking, setEditTracking] = useState("");

  const badge = getOrderStatusBadgeProps(order.status);
  const firstItem = order.items[0];
  const extraCount = order.items.length > 1 ? ` 외 ${order.items.length - 1}건` : "";
  const hasNewItems = order.items.some((item) => item.status === "new");
  const hasPreparingItems = order.items.some((item) => item.status === "preparing");

  const handleShipSubmit = () => {
    if (busy) return;
    const message = validateTrackingInput(carrier, trackingNumber);
    if (message) {
      onSetError(order.orderId, message);
      return;
    }
    onClearError(order.orderId);
    onRequestShip(order, carrier.trim(), trackingNumber.trim());
  };

  const handleSaveTracking = async (shipment: ShipmentSelector) => {
    if (busy) return;
    const ok = await onUpdateTracking(order.orderId, shipment, editCarrier, editTracking);
    if (ok) setEditingShipmentKey(null);
  };

  const startTrackingEdit = (key: string, shipment: ShipmentSelector) => {
    setEditingShipmentKey(key);
    setEditCarrier(shipment.carrier ?? DEFAULT_SELLER_COURIER);
    setEditTracking(shipment.trackingNumber ?? "");
    onClearError(order.orderId);
  };

  return (
    <tr className="align-middle hover:bg-(--field)/60">
      <td className="px-3 py-3 whitespace-nowrap">
        <p className="text-xs font-bold text-foreground">{order.orderCode}</p>
        <p className="mt-0.5 text-[11px] text-(--sub)">{formatOrderDateTime(order.createdAt)}</p>
      </td>
      <td className="max-w-[210px] px-3 py-3">
        <p className="truncate text-xs font-bold text-foreground">
          {firstItem ? `${firstItem.name}${extraCount}` : "주문 상품"}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-(--sub)">
          {firstItem && (
            <span className="truncate">
              {firstItem.option} × {firstItem.quantity}
            </span>
          )}
          {order.isPartialStoreOrder && (
            <span className="shrink-0 rounded bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold text-warn">
              합배송 일부
            </span>
          )}
        </div>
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
        <div className="flex flex-col items-end gap-1">
          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
            {hasNewItems && (
              <button type="button" disabled={busy} onClick={() => void onConfirm(order.orderId)} className="h-8 shrink-0 cursor-pointer rounded-lg bg-(--brand) px-3 text-xs font-bold text-white hover:bg-brand-hover disabled:opacity-50">
                발주 확인
              </button>
            )}
            {hasPreparingItems && (
              <form className="flex flex-nowrap items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); handleShipSubmit(); }}>
                <TrackingInputs
                  orderCode={order.orderCode}
                  carrier={carrier}
                  trackingNumber={trackingNumber}
                  onCarrierChange={(v) => { setCarrier(v); onClearError(order.orderId); }}
                  onTrackingChange={(v) => { setTrackingNumber(v); onClearError(order.orderId); }}
                />
                <button type="submit" disabled={busy} className="h-8 shrink-0 cursor-pointer rounded-lg bg-(--brand) px-2.5 text-xs font-bold text-white hover:bg-brand-hover disabled:opacity-50">
                  발송
                </button>
              </form>
            )}
            {!hasNewItems && !hasPreparingItems && shipments.length === 0 && order.carrier && order.trackingNumber && (
              <span className="text-[11px] tabular-nums whitespace-nowrap text-(--sub)">
                {order.carrier} {order.trackingNumber}
              </span>
            )}
            <button type="button" onClick={() => onOpenDetail(order)} className="h-8 shrink-0 cursor-pointer rounded-lg border border-(--line) bg-white px-2.5 text-xs font-bold text-(--brand) hover:bg-(--chip)">
              상세
            </button>
          </div>
          {(hasNewItems || hasPreparingItems) && <DelayAction order={order} busy={busy} onRequest={onRequestDelay} />}
          {shipments.map(({ key, shipment }) => (
            <div key={key} role="group" aria-label={`${order.orderCode} 배송 ${formatShipment(shipment)}`} className="flex flex-wrap items-center justify-end gap-1.5">
              <span className="text-[11px] tabular-nums text-(--sub)">{formatShipment(shipment)}</span>
              {editingShipmentKey === key ? (
                <form className="flex flex-nowrap items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void handleSaveTracking(shipment); }}>
                  <TrackingInputs
                    orderCode={`${order.orderCode} 수정`}
                    carrier={editCarrier}
                    trackingNumber={editTracking}
                    onCarrierChange={(v) => { setEditCarrier(v); onClearError(order.orderId); }}
                    onTrackingChange={(v) => { setEditTracking(v); onClearError(order.orderId); }}
                  />
                  <button type="submit" disabled={busy} className="h-8 shrink-0 cursor-pointer rounded-lg bg-(--brand) px-2.5 text-xs font-bold text-white hover:bg-brand-hover disabled:opacity-50">
                    저장
                  </button>
                  <button type="button" onClick={() => { setEditingShipmentKey(null); onClearError(order.orderId); }} className="h-8 shrink-0 cursor-pointer rounded-lg border border-(--line) bg-white px-2 text-xs font-bold text-(--sub)">
                    취소
                  </button>
                </form>
              ) : (
                <>
                  <button type="button" disabled={busy} onClick={() => startTrackingEdit(key, shipment)} className="h-8 shrink-0 cursor-pointer rounded-lg border border-(--line) bg-white px-2.5 text-xs font-bold text-(--sub) hover:border-(--brand) disabled:opacity-50">
                    송장 수정
                  </button>
                  <button type="button" disabled={busy} onClick={() => onRequestDeliver(order, shipment)} className="h-8 shrink-0 cursor-pointer rounded-lg border border-safe bg-white px-2.5 text-xs font-bold text-safe hover:bg-safe-soft disabled:opacity-50">
                    배송 완료
                  </button>
                </>
              )}
            </div>
          ))}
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
