import type { SellerOrder, SellerOrderStatus, ShipmentSelector } from "./ordersTypes";
import type { SellerBadgeTone } from "./components/SellerStatusBadge";

export const SELLER_CARRIERS = [
  "CJ대한통운",
  "롯데택배",
  "한진택배",
  "우체국택배",
  "로젠택배",
] as const;

export const DEFAULT_SELLER_COURIER = SELLER_CARRIERS[0];
export const ORDERS_PAGE_SIZE = 20;

const TRACKING_NUMBER_PATTERN = /^[0-9-]{8,20}$/;

export function listShippingShipments(items: SellerOrder["items"]) {
  const shipments = new Map<string, ShipmentSelector>();
  for (const { status, carrier, trackingNumber } of items) {
    if (status === "shipping") {
      shipments.set(JSON.stringify([carrier, trackingNumber]), { carrier, trackingNumber });
    }
  }
  return Array.from(shipments, ([key, shipment]) => ({ key, shipment }));
}

export function formatShipment({ carrier, trackingNumber }: ShipmentSelector): string {
  return `${carrier || "택배사 미입력"} · ${trackingNumber || "송장번호 미입력"}`;
}

export function validateTrackingInput(carrier: string, trackingNumber: string): string | null {
  const trimmedCarrier = carrier.trim();
  const trimmedTracking = trackingNumber.trim();
  if (!trimmedCarrier || !trimmedTracking) {
    return "택배사와 송장번호를 모두 입력해 주세요.";
  }
  if (!TRACKING_NUMBER_PATTERN.test(trimmedTracking) || trimmedTracking.replaceAll("-", "").length < 8) {
    return "송장번호는 숫자와 하이픈만 사용해 8~20자(숫자 8자리 이상)로 입력해 주세요.";
  }
  return null;
}

export const SELLER_ORDERS_PAGE_META = {
  title: "주문 · 발송 관리",
  subtitle: "신규 주문 발주 확인, 송장번호 입력, 배송 상태를 목록에서 바로 처리해요.",
} as const;

export function getOrderStatusBadgeProps(status: SellerOrderStatus): {
  tone: SellerBadgeTone;
  label: string;
} {
  switch (status) {
    case "new":
      return { tone: "danger", label: "신규 주문" };
    case "preparing":
      return { tone: "warn", label: "배송 준비" };
    case "shipping":
      return { tone: "neutral", label: "배송 중" };
    case "delivered":
      return { tone: "safe", label: "배송 완료" };
  }
}

export function formatOrderDateTime(iso: string | null): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("ko-KR", {
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
