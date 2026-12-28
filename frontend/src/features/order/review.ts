import type { SaleItem } from "@/entities/cart/cart";
import type { CartLine } from "@/entities/cart/types";

function lookup<P extends SaleItem>(line: CartLine, products: P[]) {
  const product = products.find(item => item.productId === line.productId);
  const option = product?.options?.find(o => o.optionId === line.optionId);
  const price = product?.unitPrice != null && option ? product.unitPrice + option.extraPrice : undefined;
  return { product, option, price };
}

export function reviewLines<P extends SaleItem>(
  lines: CartLine[], products: P[], before: P[], history = new Map<string, number>(),
) {
  return lines.map(line => {
    const { product, option, price } = lookup(line, products);
    const previous = lookup(line, before);
    const stock = product?.soldOut ? 0 : option?.stock ?? 0;
    const priceChanged = price != null && price !== previous.price;
    const optionChanged = !!option && !!previous.option && option.name !== previous.option.name;
    return {
      line, product: product ?? previous.product, option: option?.name ?? line.option,
      stock, blocked: stock < line.quantity || price == null,
      price, optionChanged, priceChanged,
      oldPrice: priceChanged ? previous.price : history.get(option?.optionId ?? ""),
    };
  });
}

// 직전 가격 표시는 유지하되, 이번 조회에서 새로 바뀐 상품에만 재동의를 요청한다.
export function checkChanges<P extends SaleItem>(
  lines: CartLine[], fresh: P[], previous: P[], history?: Map<string, number>,
) {
  const rows = reviewLines(lines, fresh, previous, history);
  const first = rows.findIndex(row => row.blocked || row.priceChanged || row.optionChanged);
  const prices = new Map<string, number>();
  for (const row of rows) {
    if (row.line.optionId && row.oldPrice != null) prices.set(row.line.optionId, row.oldPrice);
  }
  return { first, prices, shortage: rows.some(row => row.blocked) };
}

export function editOrder(lines: CartLine[], target: CartLine, quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity >= target.quantity) return lines;
  return lines.flatMap(line => line !== target ? [line] : quantity ? [{ ...line, quantity }] : []);
}

export function returnPath(direct?: CartLine[]) {
  return direct?.length ? "/products/" + encodeURIComponent(direct[0].productId) : "/cart";
}
