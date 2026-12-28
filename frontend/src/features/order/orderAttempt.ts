import type { CartLine } from "@/entities/cart/types";
import type { Checkout } from "@/entities/order/storage";

// 서버와 같은 기준으로 동일 옵션을 합친다. 정렬 순서와 표시 가격은 주문 식별에서 제외한다.
async function fingerprint(checkout: Checkout, lines: CartLine[]) {
  const quantities = new Map<string, number>();
  for (const line of lines) {
    const item = JSON.stringify([line.productId, line.optionId]);
    quantities.set(item, (quantities.get(item) ?? 0) + line.quantity);
  }
  const { recipient, phone, postalCode, address, detail } = checkout.delivery;
  const content = JSON.stringify([
    [...quantities].sort(), recipient, phone, postalCode, address, detail,
    checkout.request, checkout.payment,
  ]);
  // 재시도 때문에 배송지·연락처 원문을 별도 저장하지 않는다.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

type Pending = {
  idempotencyKey: string;
  signature: string;
  cart: CartLine[] | null;
};

export function readAttempt(owner: string, storage: Storage = sessionStorage) {
  const slot = owner + ":server-attempt";
  const token = storage.getItem(slot);
  if (!token) return null;
  const pending: Pending = JSON.parse(token);
  return {
    ...pending,
    finish() {
      if (storage.getItem(slot) === token) storage.removeItem(slot);
    },
  };
}

export async function beginAttempt(
  owner: string, checkout: Checkout, lines: CartLine[], cart: CartLine[] | null,
  storage: Storage = sessionStorage,
) {
  const signature = await fingerprint(checkout, lines);
  const previous = readAttempt(owner, storage);
  // 같은 주문의 재시도 키만 유지하고, 차감 기준은 이번 제출 시점의 장바구니(즉시 구매는 null)로 갱신한다.
  const idempotencyKey = previous?.signature === signature ? previous.idempotencyKey : crypto.randomUUID();
  const pending: Pending = { signature, idempotencyKey, cart };
  storage.setItem(owner + ":server-attempt", JSON.stringify(pending));
  return readAttempt(owner, storage)!;
}
