/** 옷이나 신발을 잰 치수 / 맞는 강아지 몸이나 발 치수 */
export type MeasureType = "garment" | "body";

/** reading 읽는 중, needs_check AI가 확인을 부탁함, by_hand 직접 적어야 함, saved 저장됨 */
export type SizeStatus = "reading" | "needs_check" | "by_hand" | "saved";

/** 치수는 "34"나 "28~32"처럼 글자로 두고, 모르면 빈 글자다. 신발은 발 치수만, 다른 옷은 목·가슴·등만 쓴다. */
export type SizeRow = { label: string; neck: string; chest: string; back: string; footLength: string; footWidth: string };
export type SizeTable = { measureType: MeasureType | null; rows: SizeRow[] };

export type SizeReview = SizeTable & {
  productId: string;
  name: string;
  isShoes: boolean;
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
  isShoes: boolean;
  sizes: SizeTable | null;
  /** 상품 특징의 영문 코드 */
  tags: string[];
  /** 옷이 늘어나는지. 모르거나 옷이 아니면 null */
  isStretchy: boolean | null;
};

export type FeatureChoice = { code: string; name: string };
export type ProductChoices = {
  categories: (FeatureChoice & { features: FeatureChoice[] })[];
  /** 의류·패션 중 신발일 때 features 대신 쓴다 */
  shoeFeatures: FeatureChoice[];
  /** 함께 고를 수 없는 특징 */
  conflicts: [string, string][];
};
