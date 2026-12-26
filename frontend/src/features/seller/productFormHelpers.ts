import { getSellerNoticeGroup, getSellerSubCategories } from "./categories";
import type {
  SellerMeasureBasis,
  SellerProductAction,
  SellerProductDetail,
  SellerProductOption,
  SellerProductPayload,
  SellerProductSize,
  SellerSpecCell,
} from "./types";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SIZE_MEASURE_KEY_MAP = {
  neck_cm: "neckCm",
  chest_cm: "chestCm",
  back_cm: "backCm",
  sleeve_cm: "sleeveCm",
  width_cm: "widthCm",
} as const;

export type SizeMeasureKey = keyof typeof SIZE_MEASURE_KEY_MAP;

export const MEASURE_KEY_LABELS: Record<string, string> = {
  neck_cm: "목둘레 (cm)",
  chest_cm: "가슴둘레 (cm)",
  back_cm: "등길이 (cm)",
  sleeve_cm: "소매길이 (cm)",
  width_cm: "끈/몸통 폭 (cm)",
  ingredients: "원료·알레르기 성분",
};

export function createInitialProductDetail(): SellerProductDetail {
  return {
    productId: "",
    name: "",
    brand: "",
    category: "clothes",
    categoryDetail: getSellerSubCategories("clothes")[0] ?? null,
    price: 0,
    imageUrl: "/catalog/vest.png",
    saleStatus: "pending_review",
    isStretchy: false,
    sizeMeasureType: "garment",
    rawIngredients: null,
    rawMaterials: null,
    tags: [],
    description: [],
    publishedSpecVersion: 0,
    aiExtractStatus: "unconfirmed",
    sizes: [
      {
        sizeLabel: "S",
        neckCm: null,
        chestCm: null,
        backCm: null,
        sleeveCm: null,
        widthCm: null,
        sortOrder: 1,
      },
    ],
    options: [
      {
        sizeLabel: "S",
        name: "기본 / S",
        extraPrice: 0,
        stock: 10,
        isActive: true,
        sortOrder: 1,
      },
    ],
    specCells: [],
    searchKeywords: [],
    noticeInfo: {},
    shippingPolicy: {
      shippingFee: 3000,
      freeThreshold: 50000,
      courier: "CJ대한통운",
      returnFee: 3000,
      exchangeFee: 6000,
      returnNotice: "상품 수령 후 7일 이내 단순변심 반품/교환이 가능합니다.",
    },
  };
}

export function hydrateProductDetail(raw: SellerProductDetail): SellerProductDetail {
  return {
    ...raw,
    tags: raw.tags ?? [],
    description: raw.description ?? [],
    sizes: raw.sizes ?? [],
    options: raw.options ?? [],
    specCells: raw.specCells ?? [],
    searchKeywords: raw.searchKeywords ?? [],
    noticeInfo: { ...raw.noticeInfo },
    shippingPolicy: {
      shippingFee: raw.shippingPolicy?.shippingFee ?? 3000,
      freeThreshold: raw.shippingPolicy?.freeThreshold ?? 50000,
      courier: raw.shippingPolicy?.courier ?? "CJ대한통운",
      returnFee: raw.shippingPolicy?.returnFee ?? 3000,
      exchangeFee: raw.shippingPolicy?.exchangeFee ?? 6000,
      returnNotice: raw.shippingPolicy?.returnNotice ?? "",
    },
  };
}

export function parseOptionalMeasure(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export function applyCellValueToSizes(
  sizes: SellerProductSize[],
  sizeLabel: string,
  measureKey: string,
  value: number | null,
): SellerProductSize[] {
  if (!(measureKey in SIZE_MEASURE_KEY_MAP)) return sizes;
  const field = SIZE_MEASURE_KEY_MAP[measureKey as SizeMeasureKey];
  return sizes.map((row) => (row.sizeLabel === sizeLabel ? { ...row, [field]: value } : row));
}

export function buildSimulatedSpecCells(detail: SellerProductDetail): SellerSpecCell[] {
  const noticeGroup = getSellerNoticeGroup(detail.category);
  const cropRef = detail.imageUrl || "/catalog/vest.png";

  if (noticeGroup === "food") {
    const rawText = detail.rawIngredients?.trim() ?? "";
    return [
      {
        cellId: "draft-cell-ingredients",
        sizeLabel: "공통",
        measureKey: "ingredients",
        extractedValue: rawText || null,
        confirmedValue: rawText || null,
        confidence: rawText ? 0.94 : 0.36,
        cellStatus: rawText ? "verified" : "pending_low_confidence",
        anomalyReason: rawText ? null : "원료·성분 원문 미기재(누락) — 판매자 확인 필요",
        cropRef,
        measureBasis: "unknown",
        isPublishedSynced: false,
      },
    ];
  }

  const cells: SellerSpecCell[] = [];
  detail.sizes.forEach((size, index) => {
    const chest = size.chestCm;
    const isSecondRowAnomaly = index === 1 && chest !== null && detail.sizeMeasureType === "garment";
    const flatHalf = chest !== null ? Math.max(1, Math.round((chest / 2 - 1) * 10) / 10) : null;
    const extractedChest = isSecondRowAnomaly && flatHalf !== null ? String(flatHalf * 2) : chest !== null ? String(chest) : null;

    cells.push({
      cellId: `draft-cell-${index}-chest`,
      sizeLabel: size.sizeLabel || `사이즈${index + 1}`,
      measureKey: "chest_cm",
      extractedValue: extractedChest,
      confirmedValue: chest !== null && !isSecondRowAnomaly ? String(chest) : null,
      confidence: chest === null ? 0.35 : isSecondRowAnomaly ? 0.81 : 0.96,
      cellStatus:
        chest === null
          ? "pending_low_confidence"
          : isSecondRowAnomaly
            ? "pending_anomaly"
            : "verified",
      anomalyReason:
        chest === null
          ? "가슴둘레 수치 미기재(누락) — 판매자 확인 필요"
          : isSecondRowAnomaly && flatHalf !== null
            ? `단면 ${flatHalf}×2=${flatHalf * 2} ≠ ${chest} (공식 치수 ${chest}과 불일치)`
            : null,
      cropRef,
      measureBasis: isSecondRowAnomaly ? "single_x2" : chest !== null ? "circumference" : "unknown",
      isPublishedSynced: false,
    });

    if (size.sleeveCm === null) {
      cells.push({
        cellId: `draft-cell-${index}-sleeve`,
        sizeLabel: size.sizeLabel || `사이즈${index + 1}`,
        measureKey: "sleeve_cm",
        extractedValue: null,
        confirmedValue: null,
        confidence: 0.38,
        cellStatus: "pending_low_confidence",
        anomalyReason: "소매 길이 수치 미기재(누락) — 판매자 확인 필요",
        cropRef,
        measureBasis: "unknown",
        isPublishedSynced: false,
      });
    }
  });

  return cells;
}

export function buildProductPayload(
  detail: SellerProductDetail,
  action: SellerProductAction,
): SellerProductPayload {
  const sizes: SellerProductSize[] = detail.sizes.map((size, index) => ({
    sizeId: size.sizeId && UUID_REGEX.test(size.sizeId) ? size.sizeId : undefined,
    sizeLabel: size.sizeLabel.trim(),
    neckCm: size.neckCm,
    chestCm: size.chestCm,
    backCm: size.backCm,
    sleeveCm: size.sleeveCm,
    widthCm: size.widthCm,
    sortOrder: index + 1,
  }));

  const options: SellerProductOption[] = detail.options.map((opt, index) => ({
    optionId: opt.optionId && UUID_REGEX.test(opt.optionId) ? opt.optionId : undefined,
    sizeLabel: opt.sizeLabel?.trim() ? opt.sizeLabel.trim() : null,
    name: opt.name.trim(),
    extraPrice: Number.isFinite(opt.extraPrice) ? opt.extraPrice : 0,
    stock: Number.isFinite(opt.stock) ? Math.max(0, Math.floor(opt.stock)) : 0,
    isActive: opt.isActive,
    sortOrder: index + 1,
  }));

  const specCells = detail.specCells.map((cell) => ({
    ...cell,
    cellId: UUID_REGEX.test(cell.cellId) ? cell.cellId : (undefined as unknown as string),
  }));

  return {
    name: detail.name.trim(),
    brand: detail.brand.trim(),
    category: detail.category,
    categoryDetail: detail.categoryDetail?.trim() || null,
    price: Math.max(0, Math.round(detail.price)),
    imageUrl: detail.imageUrl.trim() || "/catalog/vest.png",
    saleStatus: action === "publish" ? "on_sale" : detail.saleStatus,
    isStretchy: detail.isStretchy,
    sizeMeasureType: detail.sizeMeasureType,
    rawIngredients: detail.rawIngredients?.trim() || null,
    rawMaterials: detail.rawMaterials?.trim() || null,
    tags: detail.tags,
    description: detail.description,
    sizes,
    options,
    specCells,
    searchKeywords: detail.searchKeywords,
    noticeInfo: detail.noticeInfo,
    shippingPolicy: detail.shippingPolicy,
    action,
  };
}

export function getMeasureBasisLabel(basis: SellerMeasureBasis): string {
  switch (basis) {
    case "single_x2":
      return "단면 ×2";
    case "circumference":
      return "둘레 기준";
    case "unknown":
      return "기준 미확인";
  }
}
