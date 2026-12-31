import type { CartAction, CartLine, CartReplacement } from "./types";

export const FREE_SHIPPING = 50000;
const DELIVERY_FEE = 3000;

export type SaleItem = {
  productId: string; choices: string[]; unitPrice: number | null;
  soldOut?: boolean;
  options?: { optionId: string; name: string; stock: number; extraPrice: number }[];
};

function match(a: CartLine, b: Pick<CartLine, "productId" | "option" | "optionId">) {
  return a.productId === b.productId && (a.optionId || b.optionId ? a.optionId === b.optionId : a.option === b.option);
}

function merge(lines: CartLine[], next: CartLine) {
  const existing = lines.find(line => match(line, next));
  if (!existing) return [...lines, next];
  // 미선택 수량이 하나라도 섞이면 합친 수량 전체를 다시 선택해야 한다.
  const merged = { ...existing, quantity: existing.quantity + next.quantity };
  if (next.selected === false) merged.selected = false;
  return lines.map(line => line === existing ? merged : line);
}

export function distinctProductCount(lines: CartLine[]) {
  return new Set(lines.map(line => line.productId)).size;
}

export function itemCount(lines: CartLine[]) {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

function findItem<T extends SaleItem>(items: T[], line: CartLine) {
  const product = items.find(item => item.productId === line.productId);
  if (!product || product.unitPrice === null || product.soldOut) return;
  if (!product.options) return product.choices.includes(line.option) ? product : undefined;
  const option = product.options.find(o => o.optionId === line.optionId);
  if (!option || option.stock < line.quantity) return;
  return { ...product, unitPrice: product.unitPrice + option.extraPrice };
}

// 가격과 상품 정보는 저장하지 않고 현재 카탈로그에서 다시 확인한다.
// 기존 배열은 그대로 읽고, 첫 교체부터 상품과 승인 이력을 같은 값으로 저장한다.
export function parseStoredCart(raw: string | null): { lines: unknown; approvalIds: string[] } {
  const data = raw === null ? [] : JSON.parse(raw);
  if (Array.isArray(data)) return { lines: data, approvalIds: [] };
  if (!Array.isArray(data?.lines) || !Array.isArray(data.approvalIds) ||
    !data.approvalIds.every((id: unknown) => typeof id === "string" && id.length > 0)) {
    throw new Error("장바구니 저장 기록을 확인해 주세요.");
  }
  return data;
}

export function serializeCart(lines: CartLine[], approvalIds: string[]) {
  return JSON.stringify(approvalIds.length ? { lines, approvalIds } : lines);
}

/** 읽지 못한 저장소와 승인 기록이 비어 있는 장바구니를 구분한다. */
export function readApprovalIds(raw: string | null | undefined): string[] | null {
  if (raw === undefined) return null;
  try {
    return parseStoredCart(raw).approvalIds;
  } catch {
    return null;
  }
}

export function saveCartAction(storage: Pick<Storage, "getItem" | "setItem">, key: string,
  action: CartAction | CartReplacement, items: SaleItem[]) {
  const { lines, approvalIds } = parseStoredCart(storage.getItem(key));
  if (action.type === "replaceSoldOut") {
    if (!action.approvalId?.trim()) throw new Error("교체 승인을 확인해 주세요.");
    if (approvalIds.includes(action.approvalId)) throw new Error("이미 처리한 승인입니다.");
    approvalIds.push(action.approvalId);
  }

  const next = updateCart(validLines(lines), action, items);
  storage.setItem(key, serializeCart(next, approvalIds));
}

export function readLines(raw: string | null, items?: SaleItem[]) {
  if (!raw) return [];
  let data: unknown;
  try {
    data = parseStoredCart(raw).lines;
  } catch {
    return [];
  }
  return validLines(data, items);
}

function validLines(data: unknown, items?: SaleItem[]) {
  if (!Array.isArray(data)) return [];
  let lines: CartLine[] = [];
  let subtotal = 0;
  for (const entry of data) {
    if (!entry || !Number.isSafeInteger(entry.quantity) || entry.quantity < 1) continue;
    if (typeof entry.productId !== "string" || typeof entry.option !== "string") continue;
    if (!items && typeof entry.optionId !== "string") continue;
    const price = items ? findItem(items, entry)?.unitPrice : 0;
    if (price == null || !Number.isSafeInteger(subtotal + price * entry.quantity)) continue;
    subtotal += price * entry.quantity;
    const { productId, option, quantity } = entry;
    lines = merge(lines, { productId, option, quantity, ...(entry.optionId ? { optionId: entry.optionId } : {}), ...(entry.selected === false ? { selected: false } : {}) });
  }
  return lines;
}

export function selectedLines(lines: CartLine[]) {
  return lines.filter(line => line.selected !== false);
}

function assertUnchanged(lines: CartLine[], expected: CartLine[]) {
  if (JSON.stringify(lines) !== JSON.stringify(expected)) {
    throw new Error("장바구니가 변경됐어요. 상품과 금액을 다시 확인해 주세요.");
  }
}

export function remainingLines(lines: CartLine[], expected: CartLine[], all = false) {
  assertUnchanged(lines, expected);
  return all ? [] : lines.filter(line => line.selected === false);
}

type Quote<P extends SaleItem> = ReturnType<typeof summarize<P>>;

export function orderIssue(lines: CartLine[], items: SaleItem[]) {
  for (const line of lines) {
    const product = items.find(item => item.productId === line.productId);
    if (!product || product.soldOut) return "판매가 중단되었거나 품절된 상품이 있어요.";
    const option = product.options?.find(o => o.optionId === line.optionId);
    if (!option) return "상품 옵션을 다시 선택해 주세요.";
    if (option.stock < line.quantity) return "선택한 옵션의 재고가 부족해요. 수량을 확인해 주세요.";
  }
  return "주문할 상품의 가격과 옵션을 다시 확인해 주세요.";
}

const verified = Symbol("verified");
export type VerifiedOrder<P extends SaleItem> = Quote<P> & { [verified]: true };

// 주문 직전에 다시 받은 상품으로 선택한 옵션만 검증한다.
export function verifyOrder<P extends SaleItem>(lines: CartLine[], quote: Quote<P>, fresh: P[]): VerifiedOrder<P> {
  const checked = summarize(lines, fresh);
  if (!lines.length || checked.rows.length !== lines.length) throw new Error(orderIssue(lines, fresh));
  const changed = new Error("옵션, 수량 또는 가격이 변경됐어요. 다시 확인해 주세요.");
  const previous = new Map(quote.rows.map(row => [row.line.optionId, row]));
  if (previous.size !== lines.length || quote.rows.length !== lines.length) throw changed;
  for (const { line, amount } of checked.rows) {
    const before = previous.get(line.optionId);
    if (!line.optionId || !before || before.line.productId !== line.productId ||
        before.line.quantity !== line.quantity || before.line.option !== line.option || before.amount !== amount) {
      throw changed;
    }
    previous.delete(line.optionId);
  }
  return { ...checked, [verified]: true };
}

export function checkoutCart<T, P extends SaleItem>(
  key: string,
  expected: CartLine[],
  checked: VerifiedOrder<P>,
  save: (order: VerifiedOrder<P>) => { order: T; rollback: () => void },
  storage = localStorage,
) {
  const { lines, approvalIds } = parseStoredCart(storage.getItem(key));
  assertUnchanged(validLines(lines), expected);
  const selected = selectedLines(expected);
  if (!checked?.[verified] || !checked.rows.length ||
      checked.rows.some(({ line }) => !selected.some(item => match(item, line) && item.quantity >= line.quantity))) {
    throw new Error("주문할 상품을 다시 확인해 주세요.");
  }
  const remaining = expected.flatMap(item => {
    const bought = checked.rows.find(({ line }) => match(item, line));
    if (!bought) return [item];
    const quantity = item.quantity - bought.line.quantity;
    return quantity ? [{ ...item, quantity }] : [];
  });
  const { order, rollback } = save(checked);
  try {
    if (remaining.length || approvalIds.length) storage.setItem(key, serializeCart(remaining, approvalIds));
    else storage.removeItem(key);
  } catch (cause) {
    rollback();
    throw cause;
  }
  return order;
}

export function updateCart(lines: CartLine[], action: CartAction | CartReplacement, items: SaleItem[]): CartLine[] {
  if (action.type === "prepareOrder") {
    assertUnchanged(lines, action.expected);
    const add = action.add;
    const next = add && !lines.some(line => match(line, add))
      ? updateCart(lines, { ...add, type: "add" }, items) : lines;
    if (!action.selected.length || action.selected.some(item =>
      !next.some(line => match(line, item) && line.quantity === item.quantity))) {
      throw new Error("주문할 상품과 수량을 다시 확인해 주세요.");
    }
    return next.map(line => ({ ...line, selected: action.selected.some(item => match(line, item)) }));
  }
  if (action.type === "purchased") {
    assertUnchanged(lines, action.expected);
    // 로그인 직전 선택은 기존 회원 상품의 체크 상태와 별도로 검증한다.
    const selected = action.guestSelection ?? selectedLines(lines);
    if (action.items.some(item => !Number.isSafeInteger(item.quantity) || item.quantity < 1 ||
      ![selected, lines].every(source => source.some(line =>
        match(line, item) && item.quantity <= line.quantity)))) {
      throw new Error("주문한 상품과 장바구니가 달라졌어요.");
    }
    return lines.flatMap(line => {
      const purchased = action.items.find(item => match(line, item));
      if (!purchased) return [line];
      const quantity = line.quantity - purchased.quantity;
      return quantity ? [{ ...line, quantity }] : [];
    });
  }
  if (action.type === "addMany") {
    return action.lines.reduce((current, line) => updateCart(current, { ...line, type: "add" }, items), lines);
  }
  if (action.type === "removeMany") return remainingLines(lines, action.expected, action.all);
  if (action.type === "select") {
    return lines.map(line => !action.line || match(line, action.line)
      ? { ...line, selected: action.selected } : line);
  }
  if (action.type === "add") {
    const quantity = action.quantity ?? 1;
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error("수량을 확인해 주세요.");
    const next = { productId: action.productId, option: action.option, quantity,
      ...(action.optionId ? { optionId: action.optionId } : {}) };
    const merged = merge(lines, next);
    const combined = merged.find(line => match(line, next))!;
    const price = findItem(items, combined)?.unitPrice;
    if (price == null) throw new Error("가격과 옵션, 재고를 확인해 주세요.");
    if (!Number.isSafeInteger(summarize(lines, items).subtotal + price * quantity)) {
      throw new Error("수량을 확인해 주세요.");
    }
    return merged;
  }

  const target = lines.find(line => match(line, action.line));
  if (!target) throw new Error("장바구니가 변경됐어요. 다시 확인해 주세요.");
  if (action.type === "replaceSoldOut") {
    const stock = items.find(p => p.productId === target.productId)?.options
      ?.find(o => o.optionId === target.optionId)?.stock;
    const next = action.replacement;
    if (stock !== 0 || !next.optionId || target.quantity !== action.line.quantity ||
      target.quantity !== next.quantity || findItem(items, next)?.unitPrice !== action.unitPrice) {
      throw new Error("재고, 가격 또는 수량이 바뀌었어요. 교체안을 다시 확인해 주세요.");
    }
    const rest = lines.filter(line => line !== target);
    const updated = updateCart(rest, { ...next, type: "add" }, items);
    return target.selected === false
      ? updated.map(line => match(line, next) ? { ...line, selected: false } : line)
      : updated;
  }
  if (action.type === "remove") return lines.filter(line => line !== target);
  if (action.type === "quantity") {
    const quantity = target.quantity + action.delta;
    if (quantity < 1 || !Number.isSafeInteger(quantity)) return lines;
    if (action.delta === 1) {
      return updateCart(lines, { type: "add", productId: target.productId, optionId: target.optionId, option: target.option }, items);
    }
    return lines.map(line => line === target ? { ...line, quantity } : line);
  }

  const changed = { ...target, option: action.option, ...(action.optionId ? { optionId: action.optionId } : {}) };
  if (!findItem(items, changed)) throw new Error("선택할 수 없는 옵션이에요.");
  if (lines.some(line => line !== target && match(line, changed))) {
    const merged = merge(lines.filter(line => line !== target), changed);
    if (!findItem(items, merged.find(line => match(line, changed))!)) throw new Error("옵션 재고가 부족해요.");
    return merged;
  }
  return lines.map(line => line === target ? changed : line);
}

export function summarize<T extends SaleItem>(lines: CartLine[], items: T[]) {
  const rows = lines.flatMap(line => {
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) return [];
    const product = findItem(items, line);
    if (!product || product.unitPrice === null) return [];
    const amount = product.unitPrice * line.quantity;
    if (!Number.isSafeInteger(amount)) return [];
    const option = product.options?.find(o => o.optionId === line.optionId);
    return [{ line: option ? { ...line, option: option.name } : line, product, amount }];
  });
  const subtotal = rows.reduce((sum, row) => sum + row.amount, 0);
  const shipping = rows.length && subtotal < FREE_SHIPPING ? DELIVERY_FEE : 0;
  return {
    rows, subtotal, shipping, total: subtotal + shipping,
    remaining: Math.max(0, FREE_SHIPPING - subtotal),
  };
}

export function won(value: number) {
  return value.toLocaleString("ko-KR") + "원";
}
