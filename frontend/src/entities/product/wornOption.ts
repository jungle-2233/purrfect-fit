import index from "../../../public/product-clothes/index.json" with { type: "json" };

const prepared: Record<string, readonly { color: string; hex: string }[]> = index;
type Option = { name: string; stock: number; optionId: string; sizeId?: string | null };
type Product = { productId: string; options: readonly Option[]; soldOut?: boolean;
  sizes?: readonly { sizeId: string; sizeLabel: string }[] };

/** 미리 만들어 둔 3D 옷이 있는 상품인지 */
export function hasPreparedClothes(productId: string) {
  return (prepared[productId]?.length ?? 0) > 0;
}

export function hasTryOnColors(productId: string) {
  return (prepared[productId]?.length ?? 0) > 1;
}

export function colorHex(productId: string, color: string) {
  return prepared[productId]?.find(one => one.color === color)?.hex;
}

// 판매처가 품절 옵션 이름 앞에 "[품절]"을 붙이기도 한다
export const plainName = (name: string) => name.replace(/^\[품절\]\s*/, "");

// "색상 사이즈"로 적힌 옵션 이름. 옷은 S·M·L이고, 신발과 모자에는 XL, FREE, 1.5in, 2P도 있다. 뒤에 판매처의 옵션 번호가 붙기도 한다("레드 도트 M (813150150)")
const SIZE = "X{0,3}[SL]|M|FREE|\\d+(?:\\.\\d+)?in|\\dP";
const SIZED = new RegExp(`^(.+) (${SIZE})(?: \\(\\d+\\))?$`), ONLY_SIZE = new RegExp(`^(?:${SIZE})$`);

// 전환 전에는 3D 색상이 있어도 사이즈만 판매한다. 품절도 색상 옵션으로 취급한다.
export function hasSaleColors(item: Product) {
  return hasTryOnColors(item.productId) && item.options.some(o => SIZED.test(plainName(o.name)));
}

function colorOptions(item: Product, size: string) {
  if (!hasTryOnColors(item.productId) || !ONLY_SIZE.test(size)) return [];
  return item.options.filter(o => {
    const parts = splitSelection(o.name);
    return parts.size === size && prepared[item.productId].some(({ color }) => color === parts.color);
  });
}

export function saleColors(item: Product, size: string) {
  if (item.soldOut) return [];
  return colorOptions(item, size).filter(o => o.stock > 0).flatMap(o => splitSelection(o.name).color ?? []);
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
  return colorOptions(item, size).find(o => o.stock > 0 && splitSelection(o.name).color === color)?.name ?? "";
}

/** 이 사이즈로 파는 옵션이 모두 품절인지. 색상별로 파는 상품은 고른 색상만 본다. 파는 옵션이 없으면 품절이 아니라 false */
export function isSizeSoldOut(item: Product, color: string | null, size: string) {
  if (item.soldOut) return true;
  const sizeId = item.sizes?.find(s => s.sizeLabel === size)?.sizeId;
  const matches = item.options.filter(o => {
    if (!hasSaleColors(item)) return plainName(o.name) === size || (!!sizeId && o.sizeId === sizeId);
    const parts = splitSelection(plainName(o.name));
    return parts.color === color && parts.size === size;
  });
  return matches.length > 0 && matches.every(o => o.stock < 1);
}

export function replacementOptions(item: Product, line: { optionId?: string; option: string }) {
  if (item.soldOut || item.options.some(o => o.optionId === line.optionId)) return [];
  return colorOptions(item, line.option);
}

type Selection = { color?: string; size?: string };

export function splitSelection(name?: string): Selection {
  const parts = name?.match(SIZED);
  return parts ? { color: parts[1], size: parts[2] } : {};
}

export function optionGroups(item: Product, selected: Selection, quantity = 1,
  reserved: ReadonlyMap<string, number> = new Map()) {
  const colors = prepared[item.productId] ?? [];
  const own = [...new Set(item.options.flatMap(o => splitSelection(plainName(o.name)).size ?? []))];
  const sizes = own.every(size => /^[SML]$/.test(size)) ? ["S", "M", "L"] : own;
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
