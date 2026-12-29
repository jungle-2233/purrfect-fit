import type { CartLine } from "./types";
import { parseStoredCart, serializeCart } from "@/entities/cart/cart";

type Line = CartLine & { optionId: string };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Journal = { userId: string; guest: string; before: string | null; previousWrite?: string };
export type MergeResult =
  | { status: "empty" }
  | { status: "merged"; lines: Line[] }
  | { status: "failed"; message: string };

const guestKey = "pawfit-cart-v2:guest";
const journalKey = "pawfit-cart-v2:merge";
const checkoutKey = "pawfit-cart-v2:guest-checkout";

function identity(line: Line) {
  return JSON.stringify([line.productId, line.optionId]);
}

function isLine(value: unknown): value is Line {
  if (!value || typeof value !== "object") return false;
  const line = value as Partial<CartLine>;
  return typeof line.productId === "string" && !!line.productId.trim() &&
    typeof line.optionId === "string" && !!line.optionId.trim() &&
    typeof line.option === "string" && typeof line.quantity === "number" &&
    Number.isSafeInteger(line.quantity) && line.quantity > 0 &&
    (line.selected === undefined || typeof line.selected === "boolean");
}

// 화면 조회와 달리 일부 행을 버린 채 원본을 삭제하면 안 된다.
function parseCart(raw: string | null): Line[] {
  const { lines } = parseStoredCart(raw);
  if (!Array.isArray(lines) || !lines.every(isLine)) throw new Error("invalid cart");
  if (new Set(lines.map(identity)).size !== lines.length) throw new Error("duplicate option");
  return lines;
}

function combine(member: Line[], guest: Line[]) {
  const combined = new Map(member.map(line => [identity(line), line]));
  for (const line of guest) {
    const id = identity(line);
    const existing = combined.get(id);
    const quantity = (existing?.quantity ?? 0) + line.quantity;
    if (!Number.isSafeInteger(quantity)) throw new Error("invalid quantity");
    // 기존 회원의 체크 상태는 유지한다. 재고에 맞춰 수량을 임의로 줄이지 않는다.
    combined.set(id, { ...(existing ?? line), quantity });
  }
  return [...combined.values()];
}

// 로그인 직전 이 탭에서 선택한 수량만 보관한다. 회원 장바구니의 체크 상태와 독립적이다.
export function guestCheckoutLines(guest: CartLine[]) {
  if (!guest.every(isLine)) throw new Error("상품 옵션을 다시 확인해 주세요.");
  return guest.filter(line => line.selected !== false).map(line => ({ ...line }));
}

type CheckoutDraft = { id: string; userId: string | null; lines: Line[] };

// 주문 경로에는 임의 ID만 전달한다. 주문 수량은 이 탭에서만 복원한다.
export function rememberGuestCheckout(lines: CartLine[], tab: Store = sessionStorage) {
  const selected = guestCheckoutLines(lines);
  if (!selected.length) throw new Error("주문할 상품을 선택해 주세요.");
  const draft: CheckoutDraft = { id: crypto.randomUUID(), userId: null, lines: selected };
  tab.setItem(checkoutKey, JSON.stringify(draft));
  return draft.id;
}

function readDraft(tab: Store): CheckoutDraft | null {
  const raw = tab.getItem(checkoutKey);
  if (raw === null) return null;
  const draft: CheckoutDraft = JSON.parse(raw);
  if (!Array.isArray(draft.lines) || !draft.lines.every(isLine)) throw new Error("invalid checkout");
  return draft;
}

export function restoreGuestCheckout(
  id: string, userId: string, member: CartLine[], tab?: Store,
) {
  let draft: CheckoutDraft | null;
  try {
    draft = readDraft(tab ?? sessionStorage);
  } catch {
    return null;
  }
  if (!draft || draft.id !== id || draft.userId !== userId) return null;
  if (!draft.lines.every(item => member.some(line =>
    line.productId === item.productId && line.optionId === item.optionId && line.quantity >= item.quantity
  ))) return null;
  return draft.lines;
}

export function clearGuestCheckout(id: string, tab: Store = sessionStorage) {
  if (readDraft(tab)?.id === id) tab.removeItem(checkoutKey);
}

function transfer(userId: string, storage: Store, tab: Store): MergeResult {
  if (!userId.trim() || userId === "guest") throw new Error("invalid user");
  const memberKey = "pawfit-cart-v2:" + userId;
  const pending = storage.getItem(journalKey);
  const guest = storage.getItem(guestKey);
  const current = storage.getItem(memberKey);
  let entry: Journal = pending === null ? { userId, guest: guest ?? "[]", before: current }
    : JSON.parse(pending);

  if (entry.userId !== userId) {
    return { status: "failed", message: "이전 계정의 장바구니 병합을 먼저 완료해 주세요." };
  }
  // 다른 탭에서 비회원 수량을 바꿨다면 최초 회원 기록을 기준으로 다시 계산한다.
  // 새 기록을 쓰다가 다시 멈춰도 직전에 저장한 회원 값만 교체할 수 있다.
  if (pending !== null && guest !== entry.guest && guest !== null) {
    const written = serializeCart(combine(parseCart(entry.before), parseCart(entry.guest)),
      parseStoredCart(entry.before).approvalIds);
    if (current === entry.before || current === written || current === entry.previousWrite) {
      entry = { userId, before: entry.before, guest, previousWrite: current === entry.before ? undefined : current ?? undefined };
    }
  }
  const incoming = parseCart(entry.guest);
  if (!incoming.length && pending === null) return { status: "empty" };
  const lines = combine(parseCart(entry.before), incoming);
  const after = serializeCart(lines, parseStoredCart(entry.before).approvalIds);

  // 회원 저장 직후 또는 비회원 삭제 직후 멈췄다면 남은 단계만 수행한다.
  if (pending !== null && guest === null && current === entry.before) {
    storage.removeItem(journalKey);
    return { status: "empty" };
  }
  if (pending !== null && guest === null && current === after) {
    storage.removeItem(journalKey);
    return { status: "merged", lines };
  }
  if (guest !== entry.guest || (current !== entry.before && current !== after && current !== entry.previousWrite)) {
    return { status: "failed", message: "장바구니가 변경됐어요. 상품을 다시 확인해 주세요." };
  }
  const journal = JSON.stringify(entry);
  if (pending !== journal) storage.setItem(journalKey, journal);
  if (current !== after) storage.setItem(memberKey, after);
  if (storage.getItem(memberKey) !== after || storage.getItem(guestKey) !== guest) {
    throw new Error("cart changed");
  }
  const draft = readDraft(tab);
  if (draft && (draft.userId === null || draft.userId === userId)) {
    if (JSON.stringify(draft.lines) === JSON.stringify(guestCheckoutLines(incoming))) {
      if (!draft.userId) tab.setItem(checkoutKey, JSON.stringify({ ...draft, userId }));
    } else {
      tab.removeItem(checkoutKey);
    }
  }
  storage.removeItem(guestKey);
  storage.removeItem(journalKey);
  return incoming.length ? { status: "merged", lines } : { status: "empty" };
}

// 회원 기록을 쓰기 전 실패한 경우에만 이번 로그인에서 병합을 취소한다.
// 중간 기록이 있으면 이미 더한 수량을 다시 주문할 수 있어 취소하지 않는다.
export function cancelGuestMerge(userId: string, storage?: Store, tab?: Store) {
  try {
    const store = storage ?? localStorage;
    if (!userId.trim() || userId === "guest" || store.getItem(journalKey) !== null) return false;
    parseCart(store.getItem("pawfit-cart-v2:" + userId));
    (tab ?? sessionStorage).removeItem(checkoutKey);
    return true;
  } catch {
    return false;
  }
}

// 로그인 병합과 품절 교체가 서로의 승인 기록을 덮어쓰지 않도록 같은 잠금을 쓴다.
export function withCartLock<T>(commit: () => T, locks: Pick<LockManager, "request"> = navigator.locks) {
  if (!locks) throw new Error("이 브라우저에서는 장바구니를 안전하게 변경할 수 없어요.");
  return locks.request(journalKey, commit);
}

// 비회원 원본은 모든 탭과 계정이 공유하므로 회원별 잠금으로는 충분하지 않다.
export async function mergeGuestCart(
  userId: string,
  environment?: { storage: Store; tab: Store; locks: Pick<LockManager, "request"> },
  active: () => boolean = () => true,
): Promise<MergeResult> {
  try {
    const storage = environment?.storage ?? localStorage;
    if (!storage.getItem(journalKey) && storage.getItem(guestKey) === null) return { status: "empty" };
    const locks = environment?.locks ?? navigator.locks;
    if (!locks) return { status: "failed", message: "이 브라우저에서는 안전하게 합칠 수 없어요. HTTPS와 브라우저 지원 여부를 확인해 주세요." };
    return await withCartLock((): MergeResult =>
      active() ? transfer(userId, storage, environment?.tab ?? sessionStorage) : { status: "empty" }, locks);
  } catch {
    return { status: "failed", message: "장바구니를 합치지 못했어요. 저장 설정을 확인하고 다시 시도해 주세요." };
  }
}
