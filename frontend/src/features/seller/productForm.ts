import type { MeasureType, ProductInput, SizeRow, SizeTable } from "./productTypes";

/** unknown은 "모르겠어요"를 고른 것이고, null은 아직 안 고른 것이다. */
export type Basis = MeasureType | "unknown" | null;
export type OptionRow = SizeRow & { stock: string };
export type ProductForm = {
  category: string;
  name: string;
  brand: string;
  price: string;
  keywords: string;
  ingredients: string;
  /** 의류·패션 중 신발 */
  isShoes: boolean;
  /** 옷이 아닌 상품의 재고 */
  stock: string;
  rows: OptionRow[];
  basis: Basis;
  tags: string[];
  isStretchy: boolean | null;
};

const EDIBLE = ["food", "snack", "health"]; // 백엔드의 EDIBLE과 같다
export const MAX_KEYWORDS = 10;
const PARTS = ["neck", "chest", "back"] as const;
const FOOT_PARTS = ["footLength", "footWidth"] as const;
export type Part = (typeof PARTS | typeof FOOT_PARTS)[number];
export const PART_NAMES: Record<Part, string> = { neck: "목둘레", chest: "가슴둘레", back: "등길이", footLength: "발길이", footWidth: "발볼" };
export const partsOf = (isShoes: boolean): readonly Part[] => (isShoes ? FOOT_PARTS : PARTS);

export const emptyRow = (label = ""): OptionRow => ({ label, neck: "", chest: "", back: "", footLength: "", footWidth: "", stock: "" });
export const EMPTY_PRODUCT: ProductForm = {
  category: "", name: "", brand: "", price: "", keywords: "", ingredients: "", isShoes: false, stock: "",
  rows: ["S", "M", "L"].map((label) => emptyRow(label)),
  basis: null, tags: [], isStretchy: null,
};

export const isClothes = (category: string) => category === "clothes";
export const isEdible = (category: string) => EDIBLE.includes(category);
export const hasSizes = (rows: SizeRow[], isShoes: boolean) => rows.some((row) => partsOf(isShoes).some((part) => row[part].trim()));

export function toCount(text: string): number | null {
  const digits = text.replace(/[,\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

export function toKeywords(text: string): string[] {
  return [...new Set(text.split(",").map((word) => word.trim()).filter(Boolean))];
}

/** 특징을 고르거나 뺀다. 함께 고를 수 없는 특징은 새로 고른 쪽만 남긴다. */
export function toggleTag(tags: string[], code: string, conflicts: [string, string][]): string[] {
  if (tags.includes(code)) return tags.filter((tag) => tag !== code);
  const blocked = conflicts.filter((pair) => pair.includes(code)).flat();
  return [...tags.filter((tag) => !blocked.includes(tag)), code];
}

/** 아직 안 채운 필수 항목. 저장할 때의 자세한 검사는 toProductInput이 한다. */
export function missingFields(form: ProductForm, hasCover: boolean): string[] {
  const { category, rows } = form;
  const stocks = isClothes(category) ? rows.map((row) => row.stock) : [form.stock];
  const checks: [string, boolean][] = [
    ["상품 종류", !!category],
    ["상품 이름", !!form.name.trim()],
    ["브랜드", !!form.brand.trim()],
    ["가격", !!form.price.trim()],
    ["대표 사진", hasCover],
    ["사이즈 이름", !isClothes(category) || rows.every((row) => row.label.trim())],
    ["재고", stocks.every((stock) => stock.trim())],
    ["무엇을 잰 치수인지", !isClothes(category) || !hasSizes(rows, form.isShoes) || !!form.basis],
  ];
  return checks.filter(([, isFilled]) => !isFilled).map(([name]) => name);
}

/** 치수 표를 보낼 모양으로 바꾼다. 화면에 안 보이는 칸은 비운다. 안 되면 까닭을 준다. */
export function toSizeTable(rows: SizeRow[], basis: Basis, isShoes: boolean): { error: string } | { table: SizeTable } {
  const only = (row: SizeRow, part: Part) => (partsOf(isShoes).includes(part) ? row[part] : "");
  if (!hasSizes(rows, isShoes)) return { error: "치수를 하나 이상 적어 주세요." };
  if (!basis) return { error: "무엇을 잰 치수인지 골라 주세요." };
  return {
    table: {
      measureType: basis === "unknown" ? null : basis,
      rows: rows.map((row) => ({
        label: row.label.trim(), neck: only(row, "neck"), chest: only(row, "chest"), back: only(row, "back"),
        footLength: only(row, "footLength"), footWidth: only(row, "footWidth"),
      })),
    },
  };
}

export function toProductInput(form: ProductForm, saleStatus: ProductInput["saleStatus"]): { error: string } | { input: ProductInput } {
  const { category, rows } = form;
  const isShoes = isClothes(category) && form.isShoes;
  const price = toCount(form.price);
  const searchKeywords = toKeywords(form.keywords);
  if (!category) return { error: "어떤 상품인지 골라 주세요." };
  if (!form.name.trim()) return { error: "상품 이름을 적어 주세요." };
  if (!form.brand.trim()) return { error: "브랜드를 적어 주세요." };
  if (price === null || price < 100) return { error: "가격은 100원 이상으로 적어 주세요." };
  if (searchKeywords.length > MAX_KEYWORDS) return { error: `검색 키워드는 ${MAX_KEYWORDS}개까지 적을 수 있어요.` };
  if (searchKeywords.some((word) => word.length > 20)) return { error: "검색 키워드는 하나에 20자까지 적을 수 있어요." };

  const options: ProductInput["options"] = [];
  for (const { label, stock } of isClothes(category) ? rows : [{ label: "단일 상품", stock: form.stock }]) {
    const name = label.trim();
    const count = toCount(stock);
    if (!name) return { error: "사이즈 이름을 적어 주세요. 한 가지뿐이면 FREE라고 적어요." };
    if (count === null) return { error: isClothes(category) ? `${name} 재고를 숫자로 적어 주세요.` : "재고를 숫자로 적어 주세요." };
    if (options.some((option) => option.name === name)) return { error: `${name} 사이즈가 두 번 있어요.` };
    options.push({ name, stock: count });
  }

  let sizes: SizeTable | null = null;
  if (isClothes(category) && hasSizes(rows, isShoes)) {
    const result = toSizeTable(rows, form.basis, isShoes);
    if ("error" in result) return result;
    sizes = result.table;
  }
  return {
    input: {
      name: form.name.trim(), brand: form.brand.trim(), category, price, saleStatus, options, searchKeywords, isShoes, sizes,
      tags: form.tags, isStretchy: isClothes(category) && !isShoes ? form.isStretchy : null,
      rawIngredients: isEdible(category) ? form.ingredients.trim() : "",
    },
  };
}

/** 앞 사이즈보다 작아진 칸. 줄이 밀렸거나 숫자를 잘못 읽은 것일 수 있다. 예: "L.chest" */
export function oddCells(rows: SizeRow[]): Set<string> {
  const odd = new Set<string>();
  for (const part of [...PARTS, ...FOOT_PARTS]) {
    let largest = 0;
    for (const row of rows) {
      const size = Number(row[part].split(/[~-]/).at(-1)?.replace(/cm/i, "").trim() || NaN);
      if (Number.isNaN(size)) continue;
      if (size < largest) odd.add(`${row.label}.${part}`);
      else largest = size;
    }
  }
  return odd;
}
