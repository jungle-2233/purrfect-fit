// 실행: node --test src/entities/product/sizeVerdictText.test.mjs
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
const { misfits, sizeVerdictText } = await import("./sizeVerdictText.ts");

const dog = { name: "콩이", neckCm: 20, chestCm: 31, backCm: 24 };
const part = (verdict, slackCm) => ({ verdict, slackCm });
const size = (sizeLabel, verdict, neck, chest, back) => ({ sizeId: sizeLabel, sizeLabel, verdict, neck: part(...neck), chest: part(...chest), back: part(...back) });
const fit = (label) => size(label, "fit", ["fit", 2], ["fit", 4], ["fit", 1]);
const item = (stocks = { S: 1, M: 1 }, more = {}) => ({
  sizes: [{ sizeId: "S", neckCm: 25, chestCm: 35, backCm: 28 }],
  sizeMeasureType: "garment", isStretchy: false, soldOut: false,
  options: Object.entries(stocks).map(([sizeId, stock]) => ({ optionId: sizeId, sizeId, name: sizeId, extraPrice: 0, stock })),
  ...more,
});
const result = (verdict, sizes, more = {}) => ({ verdict, recommendedSizeId: null, closestSizeId: null, sizes, ...more });

test("맞으면 추천 사이즈와 여유를 보여 주고, 품절이 아니면 다른 사이즈를 권하지 않는다", () => {
  const text = sizeVerdictText(result("fit", [fit("S"), fit("M")], { recommendedSizeId: "S" }), item(), dog);
  assert.equal(text.title, "콩이에게 S 사이즈를 추천해요");
  assert.deepEqual(text.lines, ["콩이 치수로 추천한 사이즈예요.", "여유 · 목 2cm · 가슴 4cm · 등 1cm"]);
});

test("추천 사이즈가 품절이면 알리고, 맞고 재고가 있는 사이즈만 더 권한다", () => {
  const large = size("L", "ambiguous", ["fit", 4], ["ambiguous", 9], ["fit", 3]);
  const sizes = [fit("S"), fit("M"), fit("XL"), large];
  const { title, lines } = sizeVerdictText(result("fit", sizes, { recommendedSizeId: "S" }), item({ S: 0, M: 1, XL: 0, L: 1 }), dog);
  assert.match(title, /S 사이즈를 추천/);
  assert.deepEqual(lines.slice(2), ["S 사이즈는 지금 품절이에요.", "M 사이즈도 맞아요. 여유 · 목 2cm · 가슴 4cm · 등 1cm"]);
  const all = sizeVerdictText(result("fit", sizes, { recommendedSizeId: "S" }), item(undefined, { soldOut: true }), dog);
  assert.deepEqual(all.lines.slice(2), ["S 사이즈는 지금 품절이에요."]);
});

test("치수표에만 있고 옵션이 없는 사이즈는 살 수 없다고 알리고, 대신 권하지 않는다", () => {
  const verdict = result("fit", [fit("S"), fit("M")], { recommendedSizeId: "S" });
  // 추천 S는 품절, M은 옵션 없음, 재고는 L에만 있다
  assert.deepEqual(sizeVerdictText(verdict, item({ S: 0, L: 1 }), dog).lines.slice(2), ["S 사이즈는 지금 품절이에요."]);
  // 추천 S에 옵션이 없고 M은 재고가 있다
  assert.deepEqual(sizeVerdictText(verdict, item({ M: 1 }), dog).lines.slice(2), [
    "S 사이즈는 지금 살 수 없어요.", "M 사이즈도 맞아요. 여유 · 목 2cm · 가슴 4cm · 등 1cm",
  ]);
});

test("에이전트가 고른 맞는 사이즈의 치수와 최신 품절 상태를 보여 준다", () => {
  const verdict = result("fit", [fit("M"), fit("L")], { recommendedSizeId: "M" });
  const inStock = sizeVerdictText(verdict, item({ M: 0, L: 1 }), dog, "L");
  assert.match(inStock.title, /L 사이즈/);
  const soldOut = sizeVerdictText(verdict, item({ M: 1, L: 0 }), dog, "L");
  assert.match(soldOut.title, /L 사이즈/);
  assert.ok(soldOut.lines.includes("L 사이즈는 지금 품절이에요."));

  const needsCheck = sizeVerdictText(verdict, item(), dog, "L", true);
  assert.equal(needsCheck.title, "콩이에게 L 사이즈 치수는 맞아요");
  assert.deepEqual(needsCheck.missing, []);
});

test("애매하거나 안 맞으면 추천하지 않고 이유를 보여 준다", () => {
  const loose = size("M", "ambiguous", ["ambiguous", 11], ["ambiguous", 1], ["ambiguous", -1]);
  const text = sizeVerdictText(result("ambiguous", [loose], { closestSizeId: "M" }), item(), dog);
  assert.equal(text.badge, "애매");
  assert.equal(text.lines[0], "그나마 가까운 M 사이즈 · 목이 11cm 남아요, 가슴 여유가 1cm뿐이에요, 등이 1cm 짧아요.");
  // 모르는 부위가 있어도 다른 부위가 안 맞으면 "안 맞음"이다
  const small = size("M", "unfit", ["unknown", null], ["unfit", -3.5], ["fit", 0]);
  const unfit = sizeVerdictText(result("unfit", [small], { closestSizeId: "M" }), item(), dog);
  assert.equal(unfit.badge, "안 맞음");
  assert.equal(unfit.lines[0], "그나마 가까운 M 사이즈 · 가슴이 3.5cm 작아요.");
});

test("모르면 무엇을 모르는지 알려 준다", () => {
  const blank = size("S", "unknown", ["unknown", null], ["unknown", null], ["unknown", null]);
  const lines = (more, aDog = dog) => sizeVerdictText(result("unknown", [blank]), item(undefined, more), aDog);
  assert.match(lines({ sizes: [] }).lines[0], /사이즈표가 없어요/);
  assert.match(lines({ sizeMeasureType: "body" }).lines[0], /권장 몸 치수/);
  assert.match(lines({ sizeMeasureType: null }).lines[0], /적혀 있지 않아요/);
  const noChest = { ...dog, chestCm: null, backCm: null };
  assert.deepEqual(lines({}, noChest).lines, ["우리 아이의 가슴둘레, 등 길이를 넣으면 비교할 수 있어요."]);
  assert.deepEqual(lines({}, noChest).missing.map(({ cm }) => cm), ["chestCm", "backCm"]);
  // 아이 치수를 넣어도 비교할 수 없는 상품이면 치수를 넣으라고 하지 않는다
  assert.deepEqual(lines({ sizeMeasureType: null }, noChest).missing, []);
});

test("상품에 목둘레가 없으면 아는 부위의 결과와 확인할 것을 보여 준다", () => {
  const tight = size("S", "unknown", ["unknown", null], ["ambiguous", 1], ["fit", 1]);
  const good = size("M", "unknown", ["unknown", null], ["fit", 4], ["fit", 2]);
  const text = sizeVerdictText(result("unknown", [tight, good]), item(), dog);
  assert.deepEqual(text.lines, ["M 사이즈 · 가슴·등은 맞아요.", "목둘레는 상품에 적혀 있지 않아요. 사기 전에 판매자에게 확인해 주세요."]);
  const only = sizeVerdictText(result("unknown", [tight]), item(), dog);
  assert.equal(only.lines[0], "S 사이즈 · 등은 맞아요, 가슴 여유가 1cm뿐이에요.");
});

test("상품에 표가 있어도 비교한 사이즈가 없으면 판매자 안내를 확인한다", () => {
  const product = item(undefined, { sizes: [{ sizeId: "S", chestCm: 32 }] });
  for (const profile of [dog, { ...dog, chestCm: null }]) {
    const text = sizeVerdictText(result("unknown", []), product, profile);
    assert.equal(text.badge, "모름");
    assert.match(text.lines[0], /판매자/);
    assert.deepEqual(text.missing, []);
  }
});

test("권장 몸 치수 범위는 옷의 여유 없이 실제 판정을 표시한다", () => {
  const product = item(undefined, { sizeMeasureType: "body" });
  const body = (verdict) => size("S", verdict, ["unknown", null], [verdict, null], ["unknown", null]);
  const matched = sizeVerdictText(result("fit", [body("fit")], { recommendedSizeId: "S" }), product, dog);
  assert.match(matched.lines.join(" "), /가슴둘레.*권장 범위/);
  assert.doesNotMatch(matched.lines.join(" "), /여유|nullcm/);
  const rejected = sizeVerdictText(result("unfit", [body("unfit")]), product, dog);
  assert.equal(rejected.badge, "안 맞음");
  assert.match(rejected.title, /맞는 사이즈가 없어요/);
});

test("상품에 없는 치수는 아이 치수를 넣어 달라고 하지 않는다", () => {
  const sizes = [{ sizeId: "M", neckCm: null, chestCm: 35, backCm: 25 }];
  const noNeck = size("M", "unknown", ["unknown", null], ["fit", 4], ["fit", 1]);
  const text = sizeVerdictText(result("unknown", [noNeck]), item(undefined, { sizes }), { ...dog, neckCm: null });
  assert.deepEqual(text.lines, ["M 사이즈 · 가슴·등은 맞아요.", "목둘레는 상품에 적혀 있지 않아요. 사기 전에 판매자에게 확인해 주세요."]);
  assert.deepEqual(text.missing, []);
  // 아이의 가슴둘레도 없으면 비교할 수 있는 가슴둘레만 넣어 달라고 한다
  const blank = size("M", "unknown", ["unknown", null], ["unknown", null], ["fit", 1]);
  const both = sizeVerdictText(result("unknown", [blank]), item(undefined, { sizes }), { ...dog, neckCm: null, chestCm: null });
  assert.deepEqual(both.lines, ["우리 아이의 가슴둘레를 넣으면 비교할 수 있어요."]);
  assert.deepEqual(both.missing.map(({ cm }) => cm), ["chestCm"]);
});

test("신축성을 모르는 옷은 늘어나지 않는 옷을 기준으로 판정했다고 알린다", () => {
  const last = (sizes, verdict, isStretchy, aDog = dog) =>
    sizeVerdictText(result(verdict, sizes, { recommendedSizeId: verdict === "fit" ? "S" : null }), item(undefined, { isStretchy }), aDog).lines.at(-1);
  const noNeck = size("S", "unknown", ["unknown", null], ["fit", 4], ["fit", 1]);
  assert.match(last([fit("S")], "fit", null), /늘어나지 않는 옷을 기준으로/);
  assert.match(last([noNeck], "unknown", null), /늘어나지 않는 옷을 기준으로/);
  for (const known of [true, false]) assert.doesNotMatch(last([fit("S")], "fit", known), /늘어나지/);
  // 가슴을 비교하지 않았거나 아이 치수부터 넣어야 하면 알리지 않는다
  const noChest = size("S", "unknown", ["fit", 2], ["unknown", null], ["fit", 1]);
  assert.doesNotMatch(last([noChest], "unknown", null), /늘어나지/);
  assert.doesNotMatch(last([noNeck], "unknown", null, { ...dog, neckCm: null }), /늘어나지/);
});

test("하네스는 판매자가 안내한 몸 치수 범위로 말하고, 모르는 여유(cm)를 적지 않는다", () => {
  const harness = item(undefined, { category: "산책·외출", sizeMeasureType: "body",
    sizes: [{ sizeId: "S", neckMinCm: 18, neckCm: 26, chestMinCm: 28, chestCm: 36, backCm: null }] });
  const range = (label, verdict, neck, chest) => size(label, verdict, [neck, null], [chest, null], ["unknown", null]);
  const s = range("S", "fit", "fit", "fit");
  const m = range("M", "unfit", "unfit", "fit");
  assert.deepEqual(sizeVerdictText(result("fit", [s, m], { recommendedSizeId: "S" }), harness, dog).lines, [
    "콩이 치수로 추천한 사이즈예요.", "목둘레·가슴둘레 치수가 판매자 권장 범위에 들어요.",
  ]);
  assert.deepEqual(misfits(m), ["목둘레가 판매자 안내 범위를 벗어나요"]);
  const none = sizeVerdictText(result("unfit", [m]), harness, dog);
  assert.deepEqual([none.badge, none.title], ["안 맞음", "콩이에게 맞는 사이즈가 없어요"]);
  const both = sizeVerdictText(result("unknown", [s, range("M", "fit", "fit", "fit")]), harness, dog);
  assert.deepEqual([both.title, ...both.lines], ["콩이에게 맞는 사이즈가 여러 개예요", "S, M 사이즈가 모두 맞아요. 판매자 안내를 보고 골라 주세요."]);
  const noNeck = sizeVerdictText(result("unknown", [range("S", "unknown", "unknown", "fit")]), harness, { ...dog, neckCm: null, backCm: null });
  assert.deepEqual([noNeck.lines[0], noNeck.missing.map(({ cm }) => cm)], ["우리 아이의 목둘레를 넣으면 비교할 수 있어요.", ["neckCm"]]);
  const partial = { ...harness, sizes: [{ ...harness.sizes[0], neckMinCm: null }] };
  const unchecked = sizeVerdictText(result("unknown", [range("S", "unknown", "unknown", "fit")]), partial, { ...dog, neckCm: null });
  assert.deepEqual(unchecked.missing, []);
  assert.match(unchecked.lines[0], /확정하지 못했어요/);
});
