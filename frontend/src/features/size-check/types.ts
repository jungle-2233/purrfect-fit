export type PartKey = "neckCm" | "chestCm" | "backCm";

/** 모르거나 적혀 있지 않은 치수는 null이다. */
export type Measures = Record<PartKey, number | null>;

export type ProductSize = Measures & { name: string };

export type Product = {
  name: string;
  brand: string;
  price: number;
  imageUrl: string;
  /** 작은 사이즈부터 순서대로 */
  sizes: ProductSize[];
};

export type Verdict =
  | { status: "fit"; size: ProductSize }
  | { status: "unfit"; closest: ProductSize }
  | { status: "unknownDog"; missing: PartKey[] }
  | { status: "unknownProduct"; missing: PartKey[] };
