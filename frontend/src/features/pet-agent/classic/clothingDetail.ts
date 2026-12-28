import type { ProductDetail, ProductSize } from "@/entities/product/api";

const unknown = "확인 필요";
const wearingTags = [
  ["no_leg_insertion", "다리 끼움 없음"],
  ["leg_insertion", "다리 끼움"],
  ["back_zipper", "등판 지퍼"],
  ["velcro", "벨크로"],
  ["pullover", "머리 통과형"],
  ["all_in_one", "올인원"],
];

function cm(min: number | null, max: number | null) {
  if (max == null) return unknown;
  return min != null && min < max ? `${min}~${max}cm` : `${max}cm`;
}

function measurements(size: ProductSize) {
  if ([size.neckCm, size.chestCm, size.backCm, size.sleeveCm, size.widthCm].every(value => value == null)) {
    return unknown;
  }
  return [
    ["목", cm(size.neckMinCm, size.neckCm)],
    ["가슴", cm(size.chestMinCm, size.chestCm)],
    ["등", cm(size.backMinCm, size.backCm)],
    ...(size.sleeveCm != null ? [["소매", cm(null, size.sleeveCm)]] : []),
    ...(size.widthCm != null ? [["폭", cm(null, size.widthCm)]] : []),
  ].map(([key, value]) => key + " " + value).join(" / ");
}

export function clothingDetail(data: Pick<ProductDetail, "tags" | "options" | "sizes" | "rawMaterials" | "rawIngredients" | "price">) {
  const tags = new Set(data.tags);
  const sizes = data.sizes.map(size => ({ name: size.sizeLabel, measurement: measurements(size) }));
  const labels = new Set(sizes.map(size => size.name.trim().toUpperCase()));
  for (const option of data.options) {
    const name = option.name.trim().toUpperCase();
    if (!option.sizeId && /^(?:X{0,3}[SL]|M|[2-9]X[SL]|FREE)$/.test(name) && !labels.has(name)) {
      sizes.push({ name, measurement: unknown });
      labels.add(name);
    }
  }
  return {
    sizes,
    price: data.price.toLocaleString("ko-KR") + "원",
    material: data.rawMaterials?.trim() || unknown,
    ingredients: data.rawIngredients?.trim() || unknown,
    wearing: wearingTags.filter(([code, label]) => tags.has(code) || tags.has(label))
      .map(([, label]) => label).join(" · ") || unknown,
    harness: tags.has("harness_compatible") || tags.has("하네스 호환") ? "호환" : unknown,
  };
}
