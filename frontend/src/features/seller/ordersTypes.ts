export type SellerOrderStatus = "new" | "preparing" | "shipping" | "delivered";

export interface SellerOrderItem {
  orderItemId: string;
  productId: string;
  optionId: string;
  name: string;
  option: string;
  quantity: number;
  unitPrice: number;
  status: SellerOrderStatus;
  carrier: string | null;
  trackingNumber: string | null;
  confirmedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
}

export interface SellerOrder {
  orderId: string;
  orderCode: string;
  createdAt: string;
  status: SellerOrderStatus;
  isPartialStoreOrder: boolean;
  recipientName: string;
  phone: string;
  postalCode: string;
  address: string;
  addressDetail: string | null;
  deliveryRequest: string | null;
  paymentMethod: string;
  subtotal: number;
  shipping: number;
  total: number;
  carrier: string | null;
  trackingNumber: string | null;
  confirmedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  /** 구매자에게 알린 발송 예정일("2027-01-08"). 알린 적이 없으면 null */
  delayedUntil: string | null;
  items: SellerOrderItem[];
}

export interface SellerOrderCounts {
  all: number;
  new: number;
  preparing: number;
  shipping: number;
  delivered: number;
}

export interface SellerOrdersResponse {
  counts: SellerOrderCounts;
  totalCount: number;
  limit: number;
  offset: number;
  orders: SellerOrder[];
}

export type DelayReason = "restock" | "busy" | "carrier";

export interface ShipSellerOrderPayload {
  carrier: string;
  trackingNumber: string;
}

export type ShipmentSelector = Pick<SellerOrderItem, "carrier" | "trackingNumber">;
