import type { SaleItem } from "@/entities/cart/cart";
import type { CartLine } from "@/entities/cart/types";

function lookup<P extends SaleItem>(line: CartLine, products: P[]) {
  const product = products.find(item => item.productId === line.productId);
  const option = product?.options?.find(o => o.optionId === line.optionId);
  const price = product?.unitPrice != null && option ? product.unitPrice + option.extraPrice : undefined;
  return { product, option, price };
}

export function reviewLines<P extends SaleItem>(lines: CartLine[], products: P[], before: P[]) {
  return lines.map(line => {
    const { product, option, price } = lookup(line, products);
    const previous = lookup(line, before);
    const stock = product?.soldOut ? 0 : option?.stock ?? 0;
    return {
      line, product: product ?? previous.product, option: option?.name ?? line.option,
      stock, blocked: stock < line.quantity || price == null,
      price, oldPrice: price != null && price !== previous.price ? previous.price : undefined,
    };
  });
}

export function editOrder(lines: CartLine[], target: CartLine, quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity >= target.quantity) return lines;
  return lines.flatMap(line => line !== target ? [line] : quantity ? [{ ...line, quantity }] : []);
}

export function returnPath(direct?: CartLine[]) {
  return direct?.length ? "/products/" + encodeURIComponent(direct[0].productId) : "/cart";
}
