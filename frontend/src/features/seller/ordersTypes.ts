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

export interface ShipSellerOrderPayload {
  carrier: string;
  trackingNumber: string;
}

export type ShipmentSelector = Pick<SellerOrderItem, "carrier" | "trackingNumber">;
