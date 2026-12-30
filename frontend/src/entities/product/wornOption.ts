import index from "../../../public/product-clothes/index.json" with { type: "json" };

const prepared: Record<string, readonly { color: string; hex: string }[]> = index;
type Option = { name: string; stock: number; optionId: string; sizeId?: string | null };
type Product = { productId: string; options: readonly Option[]; soldOut?: boolean;
  sizes?: readonly { sizeId: string; sizeLabel: string }[] };

export function hasTryOnColors(productId: string) {
  return (prepared[productId]?.length ?? 0) > 1;
}

export function colorHex(productId: string, color: string) {
  return prepared[productId]?.find(one => one.color === color)?.hex;
}

// 판매처가 품절 옵션 이름 앞에 "[품절]"을 붙이기도 한다
export const plainName = (name: string) => name.replace(/^\[품절\]\s*/, "");

// 전환 전에는 3D 색상이 있어도 사이즈만 판매한다. 품절도 색상 옵션으로 취급한다.
export function hasSaleColors(item: Product) {
  return hasTryOnColors(item.productId) && item.options.some(o => /^.+ [SML]$/.test(plainName(o.name)));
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

// 옵션 이름이 "S (1~4kg)"처럼 사이즈 이름과 다르면, 그 사이즈에 이어진 하나뿐인 옵션을 쓴다
function sizeOption(item: Product, size: string) {
  if (item.options.some(o => o.name === size)) return size;
  const sizeId = item.sizes?.find(s => s.sizeLabel === size)?.sizeId;
  const linked = sizeId ? item.options.filter(o => o.sizeId === sizeId) : [];
  return linked.length === 1 ? linked[0].name : size;
}

export function wornOption(item: Product, color: string | null, size: string) {
  if (!hasTryOnColors(item.productId)) return sizeOption(item, size);
  if (item.soldOut) return "";
  if (!hasSaleColors(item)) {
    return item.options.some(o => o.name === size && o.stock > 0) ? size : "";
  }
  return color && saleColors(item, size).includes(color) ? `${color} ${size}` : "";
}

/** 이 사이즈로 파는 옵션이 모두 품절인지. 색상별로 파는 상품은 고른 색상만 본다. 파는 옵션이 없으면 품절이 아니라 false */
export function isSizeSoldOut(item: Product, color: string | null, size: string) {
  if (item.soldOut) return true;
  const sizeId = item.sizes?.find(s => s.sizeLabel === size)?.sizeId;
  const name = hasSaleColors(item) ? `${color} ${size}` : size;
  const matches = item.options.filter(o => plainName(o.name) === name
    || (!hasSaleColors(item) && !!sizeId && o.sizeId === sizeId));
  return matches.length > 0 && matches.every(o => o.stock < 1);
}

export function replacementOptions(item: Product, line: { optionId?: string; option: string }) {
  if (item.soldOut || item.options.some(o => o.optionId === line.optionId)) return [];
  return colorOptions(item, line.option);
}

type Selection = { color?: string; size?: string };

export function splitSelection(name?: string): Selection {
  const parts = name?.match(/^(.+) ([SML])$/);
  return parts ? { color: parts[1], size: parts[2] } : {};
}

export function optionGroups(item: Product, selected: Selection, quantity = 1,
  reserved: ReadonlyMap<string, number> = new Map()) {
  const colors = prepared[item.productId] ?? [];
  const sizes = ["S", "M", "L"];
  function button(axis: keyof Selection, value: string, hex?: string) {
    const next = { ...selected, [axis]: value };
    const matches = item.options.filter(o => {
      const { color, size } = splitSelection(o.name);
      return size && colors.some(c => c.color === color) &&
        (!next.color || color === next.color) && (!next.size || size === next.size);
    });
    const available = matches.filter(o => o.stock > 0 && !item.soldOut);
    const status = !matches.length ? "미판매" : !available.length ? "품절"
      : available.some(o => o.stock - (reserved.get(o.optionId) ?? 0) >= quantity) ? "" : "수량 부족";
    const option = !status && next.color && next.size ? matches[0] : undefined;
    return { value, hex, next, option, status, pressed: selected[axis] === value };
  }
  return [
    { label: "색상", buttons: colors.map(({ color, hex }) => button("color", color, hex)) },
    { label: "사이즈", buttons: sizes.map(size => button("size", size)) },
  ];
}
