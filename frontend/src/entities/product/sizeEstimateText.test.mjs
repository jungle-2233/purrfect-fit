// 실행: node --test src/entities/product/sizeEstimateText.test.mjs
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
const { sizeEstimateText } = await import("./sizeEstimateText.ts");
const { sizeVerdictText } = await import("./sizeVerdictText.ts");

const unknown = { verdict: "unknown", slackCm: null };
const sizes = ["S", "M", "L"].map((sizeLabel) => ({ sizeId: `id-${sizeLabel}`, sizeLabel, verdict: "unknown", neck: unknown, chest: unknown, back: unknown }));
const byWeight = { basis: "weight", sizeIds: ["id-M", "id-L"], stage: null, dogCount: 0, sizeDogCount: 0, smallDogCount: 0, largeDogCount: 0, hasExample: false };
const byReviews = { ...byWeight, basis: "reviews", sizeIds: ["id-M"], stage: "weight", dogCount: 5, sizeDogCount: 4 };

test("몸무게로 어림했으면 어림했다고 밝히고, 두 사이즈에 걸치면 둘 다 보여 준다", () => {
  assert.deepEqual(sizeEstimateText({ estimate: byWeight, sizes }), {
    size: "예상 사이즈 M~L", reason: "몸무게로 어림한 예상 사이즈예요", hint: "가슴둘레를 재면 더 정확해요",
  });
  assert.equal(sizeEstimateText({ estimate: null, sizes }), null);
});

test("후기로 골랐으면 마리 수를 밝히고, 작았다는 답과 예시 후기를 숨기지 않는다", () => {
  assert.equal(sizeEstimateText({ estimate: byReviews, sizes }).reason, "몸무게가 비슷한 아이 5마리 중 4마리가 고른 사이즈예요");
  const mixed = { ...byReviews, stage: "breed_weight", smallDogCount: 1, hasExample: true };
  assert.equal(sizeEstimateText({ estimate: mixed, sizes }).reason, "견종·몸무게가 비슷한 아이 5마리 중 4마리가 고른 사이즈예요 · 작았어요 1마리 · 예시 후기");
});

test("예상 사이즈는 추천이라고 하지 않고, 치수를 넣는 칸을 그대로 준다", () => {
  const item = { sizes: [{ sizeId: "id-M", neckCm: null, chestCm: 41, backCm: null }], sizeMeasureType: "garment", isStretchy: false, soldOut: false, options: [] };
  const dog = { name: "콩이", neckCm: null, chestCm: null, backCm: null };
  const text = sizeVerdictText({ verdict: "unknown", recommendedSizeId: null, closestSizeId: null, sizes, estimate: byWeight }, item, dog);
  assert.equal(text.badge, "예상");
  assert.equal(text.title, "콩이의 예상 사이즈 M~L");
  assert.deepEqual(text.missing.map(({ cm }) => cm), ["chestCm"]);
});
