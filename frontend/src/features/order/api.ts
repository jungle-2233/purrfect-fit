import { apiRequest } from "@/lib/apiClient";
import { listAddresses } from "@/entities/address/api";
import type { CartLine } from "@/entities/cart/types";
import { notifyOrderHistoryChange } from "@/entities/order/orderHistoryChange";
import type { Checkout, DeliveryAddress, Receipt } from "@/entities/order/storage";

type Address = {
  recipientName: string; phone: string; postalCode: string;
  address: string; addressDetail: string | null;
};

type ServerReceipt = Address & {
  orderId: string; orderCode: string; createdAt: string; subtotal: number; shipping: number; total: number;
  deliveryRequest: string | null; paymentMethod: string;
  items: (Receipt["items"][number] & { orderItemId: string; status: string })[];
};

function delivery(row: Address): DeliveryAddress {
  return { recipient: row.recipientName, phone: row.phone, postalCode: row.postalCode,
    address: row.address, detail: row.addressDetail ?? "" };
}

function toReceipt(row: ServerReceipt): Receipt {
  return {
    id: row.orderId, orderCode: row.orderCode, createdAt: row.createdAt, items: row.items,
    subtotal: row.subtotal, shipping: row.shipping, total: row.total,
    checkout: { delivery: delivery(row), request: row.deliveryRequest ?? "", payment: row.paymentMethod },
  };
}

export async function fetchDefaultDelivery(userId: string) {
  const row = (await listAddresses(userId)).find(address => address.isDefault);
  return row ? delivery(row) : null;
}

export async function fetchAddresses(userId: string) {
  const rows = await apiRequest<Address[]>("/api/orders/recent-addresses?expectedUserId=" + encodeURIComponent(userId),
    { cache: "no-store" });
  return rows.map(delivery);
}

export type Purchase = {
  orderItemId: string; productId: string; name: string; option: string; purchasedOn: string;
};

export function fetchPurchases() {
  return apiRequest<Purchase[]>("/api/orders/me", { cache: "no-store" });
}

export async function lookupAttempt(expectedUserId: string, idempotencyKey: string) {
  const result = await apiRequest<ServerReceipt | null>("/api/orders/attempt", {
    method: "POST", body: { expectedUserId, idempotencyKey },
  });
  if (result) notifyOrderHistoryChange(expectedUserId, result.orderId);
  return result ? toReceipt(result) : null;
}

export async function createOrder(
  expectedUserId: string, idempotencyKey: string, form: Checkout,
  rows: { line: CartLine; amount: number }[],
) {
  const { recipient, phone, postalCode, address, detail } = form.delivery;
  const result = await apiRequest<ServerReceipt>("/api/orders", {
    method: "POST",
    body: {
      expectedUserId, idempotencyKey,
      checkout: { recipientName: recipient, phone, postalCode, address, addressDetail: detail,
        deliveryRequest: form.request, paymentMethod: form.payment },
      items: rows.map(({ line, amount }) => ({
        productId: line.productId, optionId: line.optionId, quantity: line.quantity,
        expectedUnitPrice: amount / line.quantity,
      })),
    },
  });
  notifyOrderHistoryChange(expectedUserId, result.orderId);
  return toReceipt(result);
}
