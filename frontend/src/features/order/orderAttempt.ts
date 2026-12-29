import type { CartLine } from "@/entities/cart/types";
import type { Checkout, Receipt } from "@/entities/order/storage";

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
  guestCheckout?: { id: string; lines: CartLine[] };
};

export function readAttempt(owner: string, storage: Storage = sessionStorage) {
  const slot = owner + ":server-attempt";
  const token = storage.getItem(slot);
  if (!token) return null;
  const pending: Pending = JSON.parse(token);
  return {
    ...pending,
    finish() {
      if (storage.getItem(slot) !== token) return;
      // 완료 후 새로고침에는 이 탭에서 마지막으로 완료한 비회원 주문의 조회 키만 사용한다.
      if (pending.guestCheckout) {
        storage.setItem(owner + ":guest-receipt", JSON.stringify({
          guestId: pending.guestCheckout.id, attemptKey: pending.idempotencyKey,
        }));
      }
      storage.removeItem(slot);
    },
  };
}

export async function restoreCheckout(
  owner: string, guestId: string | undefined, lookup: (key: string) => Promise<Receipt | null>,
  storage: Storage = sessionStorage,
) {
  const raw = guestId && storage.getItem(owner + ":guest-receipt");
  if (raw) {
    const last = JSON.parse(raw);
    if (last?.guestId === guestId && typeof last.attemptKey === "string") {
      // 이미 처리한 결제는 영수증만 표시한다. 이후에 담은 상품이나 다른 주문 시도는 건드리지 않는다.
      const saved = await lookup(last.attemptKey);
      return { pending: null, saved, mismatch: false, missingReceipt: saved === null };
    }
  }
  return lookupPending(owner, lookup, storage);
}

export async function lookupPending(
  owner: string, lookup: (key: string) => Promise<Receipt | null>, storage: Storage = sessionStorage,
) {
  const pending = readAttempt(owner, storage);
  const saved = pending && await lookup(pending.idempotencyKey);
  const mismatch = !!(pending && saved && (!saved.checkout ||
    pending.signature !== await fingerprint(saved.checkout, saved.items)));
  return { pending, saved, mismatch };
}

export async function beginAttempt(
  owner: string, checkout: Checkout, lines: CartLine[], cart: CartLine[] | null,
  storage: Storage = sessionStorage, guestCheckout?: Pending["guestCheckout"],
) {
  const signature = await fingerprint(checkout, lines);
  const previous = readAttempt(owner, storage);
  // 조회가 먼저 끝나도 최초 요청은 뒤늦게 저장될 수 있다. 영수증 확인 전에는 수정해도 키를 유지한다.
  const idempotencyKey = previous?.idempotencyKey ?? crypto.randomUUID();
  const pending: Pending = { signature, idempotencyKey, cart, guestCheckout };
  storage.setItem(owner + ":server-attempt", JSON.stringify(pending));
  return readAttempt(owner, storage)!;
}
