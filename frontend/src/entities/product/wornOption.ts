import index from "../../../public/product-clothes/index.json" with { type: "json" };

const prepared: Record<string, readonly { color: string }[]> = index;
type Option = { name: string; stock: number; optionId: string };
type Product = { productId: string; options: readonly Option[]; soldOut?: boolean };

export function hasTryOnColors(productId: string) {
  return (prepared[productId]?.length ?? 0) > 1;
}

// 전환 전에는 3D 색상이 있어도 사이즈만 판매한다. 품절도 색상 옵션으로 취급한다.
export function hasSaleColors(item: Product) {
  return hasTryOnColors(item.productId) && item.options.some(o => /^.+ [SML]$/.test(o.name));
}

function colorOptions(item: Product, size: string) {
  if (!hasTryOnColors(item.productId) || !/^[SML]$/.test(size)) return [];
  return item.options.filter(o =>
    prepared[item.productId].some(({ color }) => o.name === `${color} ${size}`));
}

export function saleColors(item: Product, size: string) {
  if (item.soldOut) return [];
  return colorOptions(item, size).filter(o => o.stock > 0).map(o => o.name.slice(0, -2));
}

export function wornOption(item: Product, color: string | null, size: string) {
  if (!hasTryOnColors(item.productId)) return size;
  if (item.soldOut) return "";
  if (!hasSaleColors(item)) {
    return item.options.some(o => o.name === size && o.stock > 0) ? size : "";
  }
  return color && saleColors(item, size).includes(color) ? `${color} ${size}` : "";
}

export function replacementOptions(item: Product, line: { optionId?: string; option: string }) {
  if (item.soldOut || item.options.some(o => o.optionId === line.optionId)) return [];
  return colorOptions(item, line.option);
}
