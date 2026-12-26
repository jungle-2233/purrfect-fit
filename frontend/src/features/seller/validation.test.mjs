import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? `${name}.ts` : name, context);
  },
});

const {
  detectFlatTimesTwoAnomaly,
  findForbiddenReturnPhrases,
  validateNoticeInfo,
  countUnresolvedSpecCells,
  validateProductForPublish,
} = await import("./validation.ts");
const {
  getSellerNoticeGroup,
  isSellerProductCategory,
  formatSellerCategoryPath,
} = await import("./categories.ts");
const {
  createInitialProductDetail,
  parseOptionalMeasure,
  buildSimulatedSpecCells,
  buildProductPayload,
} = await import("./productFormHelpers.ts");

const VALID_CLOTHES_NOTICE = {
  material: "겉감 폴리에스터 100%, 안감 면 100%",
  origin: "대한민국",
  manufacturer: "(주)도그아이",
  careMethod: "미온수 중성세제 손세탁",
};

const VALID_FOOD_NOTICE = {
  origin: "대한민국",
  manufacturer: "뽀시래기 펫푸드",
  expirationDate: "제조일로부터 18개월",
  storageMethod: "직사광선을 피하고 서늘한 곳에 밀봉 보관",
};

function makePublishableClothesDetail(overrides = {}) {
  const base = createInitialProductDetail();
  return {
    ...base,
    productId: "prod-test-001",
    name: "포근 방한 조끼",
    brand: "도그아이",
    category: "clothes",
    price: 34000,
    imageUrl: "/catalog/vest.png",
    sizes: [
      {
        sizeLabel: "S",
        neckCm: 24,
        chestCm: 36,
        backCm: 22,
        sleeveCm: null,
        widthCm: null,
        sortOrder: 1,
      },
    ],
    options: [
      {
        sizeLabel: "S",
        name: "오트밀 / S",
        extraPrice: 0,
        stock: 5,
        isActive: true,
        sortOrder: 1,
      },
    ],
    specCells: [
      {
        cellId: "cell-1",
        sizeLabel: "S",
        measureKey: "chest_cm",
        extractedValue: "36",
        confirmedValue: "36",
        confidence: 0.96,
        cellStatus: "verified",
        anomalyReason: null,
        cropRef: "/catalog/vest.png",
        measureBasis: "circumference",
        isPublishedSynced: true,
      },
    ],
    noticeInfo: { ...VALID_CLOTHES_NOTICE },
    ...overrides,
  };
}

test("detectFlatTimesTwoAnomaly: 단면×2 불일치 감지 및 정상/빈 값·비양수 안전 처리", () => {
  const mismatch = detectFlatTimesTwoAnomaly(18, 38);
  assert.equal(mismatch.hasAnomaly, true);
  assert.equal(mismatch.expectedTotal, 36);
  assert.ok(mismatch.reason);

  const consistent = detectFlatTimesTwoAnomaly(19, 38);
  assert.equal(consistent.hasAnomaly, false);
  assert.equal(consistent.expectedTotal, 38);
  assert.equal(consistent.reason, null);

  const halfStep = detectFlatTimesTwoAnomaly(18.5, 37);
  assert.equal(halfStep.hasAnomaly, false);
  assert.equal(halfStep.expectedTotal, 37);

  for (const [flatCm, totalCm] of [
    [null, 38],
    [18, null],
    [undefined, undefined],
    [Number.NaN, 38],
    [18, Number.POSITIVE_INFINITY],
    [0, 38],
    [-4, 38],
    [18, 0],
    [18, -10],
  ]) {
    const res = detectFlatTimesTwoAnomaly(flatCm, totalCm);
    assert.equal(res.hasAnomaly, false, `flat=${String(flatCm)}, total=${String(totalCm)}`);
    assert.equal(res.expectedTotal, null);
    assert.equal(res.reason, null);
  }
});

test("findForbiddenReturnPhrases: 전자상거래법 금지 문구 및 공백 변형 감지, 적법 문구 통과", () => {
  for (const [text, expected] of [
    ["수령 후 7일 이내 단순변심 반품 불가합니다.", ["단순변심 반품 불가"]],
    ["개봉 후   무조건\n반품 불가 안내", ["개봉 후 무조건 반품 불가"]],
    ["단순   변심   반품 불가 상품입니다.", ["단순변심 반품 불가"]],
    ["왕복 배송비 전액 구매자 부담 원칙", ["전액 구매자 부담"]],
    [
      "단순변심 반품 불가 및 개봉 후 무조건 반품 불가, 전액 구매자 부담",
      ["단순변심 반품 불가", "개봉 후 무조건 반품 불가", "전액 구매자 부담"],
    ],
  ]) {
    assert.deepEqual(findForbiddenReturnPhrases(text), expected, text);
  }

  for (const compliant of [
    "",
    "   ",
    "상품 수령 후 7일 이내 단순변심 반품/교환이 가능합니다. (왕복 배송비 6,000원)",
    "단순변심에 의한 반품은 왕복 택배비 차감 후 환불됩니다.",
  ]) {
    assert.deepEqual(findForbiddenReturnPhrases(compliant), [], compliant);
  }
});

test("validateNoticeInfo: 카테고리별 필수 고시 항목, 공백 및 '상세설명/상세페이지 참조' 차단", () => {
  assert.equal(validateNoticeInfo("clothes", VALID_CLOTHES_NOTICE).valid, true);
  assert.equal(validateNoticeInfo("food", VALID_FOOD_NOTICE).valid, true);

  for (const key of ["material", "origin", "manufacturer", "careMethod"]) {
    const res = validateNoticeInfo("clothes", { ...VALID_CLOTHES_NOTICE, [key]: "   " });
    assert.equal(res.valid, false, `clothes missing ${key}`);
    assert.ok(res.errors[key]);
  }

  for (const key of ["origin", "manufacturer", "expirationDate", "storageMethod"]) {
    const res = validateNoticeInfo("food", { ...VALID_FOOD_NOTICE, [key]: "" });
    assert.equal(res.valid, false, `food missing ${key}`);
    assert.ok(res.errors[key]);
  }

  for (const blocked of ["상세설명 참조", "상세 설명 참조", "상세페이지 참조", "상세 페이지 참조"]) {
    const onRequired = validateNoticeInfo("clothes", { ...VALID_CLOTHES_NOTICE, material: blocked });
    assert.equal(onRequired.valid, false, `required=${blocked}`);
    assert.ok(onRequired.errors.material);

    const onOptional = validateNoticeInfo("food", { ...VALID_FOOD_NOTICE, ingredients: blocked });
    assert.equal(onOptional.valid, false, `optional=${blocked}`);
    assert.ok(onOptional.errors.ingredients);
  }
});

test("countUnresolvedSpecCells & validateProductForPublish: 미해결 셀·고시·반품 문구 차단 및 해결 후 발행 허용", () => {
  const cells = [
    { cellStatus: "verified" },
    { cellStatus: "pending_anomaly" },
    { cellStatus: "pending_low_confidence" },
    { cellStatus: "missing_fixed" },
    { cellStatus: "approved" },
    { cellStatus: "rejected" },
  ];
  assert.equal(countUnresolvedSpecCells(cells), 2);

  for (const unresolvedStatus of ["pending_anomaly", "pending_low_confidence"]) {
    const blockedByCell = makePublishableClothesDetail({
      specCells: [
        {
          cellId: "cell-pending",
          sizeLabel: "S",
          measureKey: "sleeve_cm",
          extractedValue: null,
          confirmedValue: null,
          confidence: 0.35,
          cellStatus: unresolvedStatus,
          anomalyReason: "확인 필요",
          cropRef: "/catalog/vest.png",
          measureBasis: "unknown",
          isPublishedSynced: false,
        },
      ],
    });
    const res = validateProductForPublish(blockedByCell);
    assert.equal(res.valid, false, unresolvedStatus);
    assert.ok(res.fieldErrors.specCells);
  }

  const blockedByNotice = makePublishableClothesDetail({
    noticeInfo: { ...VALID_CLOTHES_NOTICE, careMethod: "상세설명 참조" },
  });
  assert.equal(validateProductForPublish(blockedByNotice).valid, false);
  assert.ok(validateProductForPublish(blockedByNotice).fieldErrors["notice.careMethod"]);

  const blockedByReturn = makePublishableClothesDetail({
    shippingPolicy: {
      ...createInitialProductDetail().shippingPolicy,
      returnNotice: "단순변심 반품 불가",
    },
  });
  assert.equal(validateProductForPublish(blockedByReturn).valid, false);
  assert.ok(validateProductForPublish(blockedByReturn).fieldErrors.returnNotice);

  for (const resolvedStatus of ["verified", "approved", "missing_fixed", "rejected"]) {
    const allowed = makePublishableClothesDetail({
      specCells: [
        {
          cellId: `cell-${resolvedStatus}`,
          sizeLabel: "S",
          measureKey: "sleeve_cm",
          extractedValue: null,
          confirmedValue: null,
          confidence: 0.9,
          cellStatus: resolvedStatus,
          anomalyReason: null,
          cropRef: "/catalog/vest.png",
          measureBasis: "circumference",
          isPublishedSynced: true,
        },
      ],
    });
    assert.equal(validateProductForPublish(allowed).valid, true, resolvedStatus);
  }
});

test("categories & productFormHelpers: 카테고리 분기 및 미기재 치수 null 보존(임의 추정 0건)", () => {
  assert.equal(isSellerProductCategory("clothes"), true);
  assert.equal(isSellerProductCategory("unknown"), false);
  assert.equal(getSellerNoticeGroup("clothes"), "clothes");
  assert.equal(getSellerNoticeGroup("outdoor"), "clothes");
  assert.equal(getSellerNoticeGroup("food"), "food");
  assert.equal(getSellerNoticeGroup("snack"), "food");
  assert.equal(formatSellerCategoryPath("clothes", "패딩·코트"), "의류·패션 > 패딩·코트");

  assert.equal(parseOptionalMeasure(""), null);
  assert.equal(parseOptionalMeasure("   "), null);
  assert.equal(parseOptionalMeasure("-5"), null);
  assert.equal(parseOptionalMeasure("abc"), null);
  assert.equal(parseOptionalMeasure("24.5"), 24.5);

  const detail = makePublishableClothesDetail({ specCells: [] });
  const generated = buildSimulatedSpecCells(detail);
  const sleeveCell = generated.find((cell) => cell.measureKey === "sleeve_cm");
  assert.ok(sleeveCell);
  assert.equal(sleeveCell.extractedValue, null);
  assert.equal(sleeveCell.confirmedValue, null);
  assert.equal(sleeveCell.cellStatus, "pending_low_confidence");

  const payload = buildProductPayload(detail, "draft");
  assert.equal(payload.sizes[0].sleeveCm, null);
  assert.equal(payload.saleStatus, "pending_review");
});
