import type { SaleItem } from "@/entities/cart/cart";
import type { CartLine } from "@/entities/cart/types";

function optionKey(line: CartLine) {
  return JSON.stringify([line.productId, line.optionId]);
}

export function checkCartStock(
  lines: CartLine[],
  products: (SaleItem & { name: string })[],
  notified: string[],
) {
  const current = new Set(lines.map(optionKey));
  const history = new Set(notified.filter(key => current.has(key)));
  const soldOut: SoldOutCartOption[] = [];
  const shortages: string[] = [];
  const byId = new Map(products.map(product => [product.productId, product]));

  for (const line of lines) {
    const product = byId.get(line.productId);
    const option = product?.options?.find(item => item.optionId === line.optionId);
    if (!product || !option) continue;
    const key = optionKey(line);
    const label = `${product.name} (${option.name})`;
    if (option.stock === 0) {
      soldOut.push({ key, label, line });
    } else if (!product.soldOut) {
      history.delete(key);
      if (option.stock < line.quantity) {
        shortages.push(`${label} · ${line.quantity}개 중 ${option.stock}개 남음`);
      }
    }
  }

  const newAlerts = soldOut.filter(item => !history.has(item.key));
  return { soldOut, newAlerts, shortages, history: [...new Set([...history, ...soldOut.map(item => item.key)])] };
}

export type SoldOutCartOption = { key: string; label: string; line: CartLine };
