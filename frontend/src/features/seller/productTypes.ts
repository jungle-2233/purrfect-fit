/** 옷을 잰 치수 / 맞는 강아지 몸 치수 */
export type MeasureType = "garment" | "body";

/** reading 읽는 중, needs_check AI가 확인을 부탁함, by_hand 직접 적어야 함, saved 저장됨 */
export type SizeStatus = "reading" | "needs_check" | "by_hand" | "saved";

/** 치수는 "34"나 "28~32"처럼 글자로 두고, 모르면 빈 글자다. */
export type SizeRow = { label: string; neck: string; chest: string; back: string };
export type SizeTable = { measureType: MeasureType | null; rows: SizeRow[] };

export type SizeReview = SizeTable & {
  productId: string;
  name: string;
  status: SizeStatus;
  reason: string | null;
  photos: string[];
};

export type ProductInput = {
  name: string;
  brand: string;
  category: string;
  price: number;
  saleStatus: "on_sale" | "pending_review";
  options: { name: string; stock: number }[];
  searchKeywords: string[];
  rawIngredients: string;
  sizes: SizeTable | null;
};
