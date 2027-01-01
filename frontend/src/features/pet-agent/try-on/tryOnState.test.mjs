// 실행: node --test src/features/pet-agent/try-on/tryOnState.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { firstSize } = await import("../../../components/dog-3d/firstSize.ts");
const { NOTHING_WORN, tryOnReducer, wearingOf } = await import("./tryOnState.ts");

const itemOf = (...labels) => ({ sizes: labels.map((sizeLabel) => ({ sizeLabel })) });
const clothes = ["빨강", "파랑"].map((color) => ({ item: itemOf("S", "M", "L"), color }));
const verdictOf = (recommended, closest = null) => ({
  recommendedSizeId: recommended && `id-${recommended}`,
  closestSizeId: closest && `id-${closest}`,
  sizes: ["S", "M", "L", "XL"].map((sizeLabel) => ({ sizeId: `id-${sizeLabel}`, sizeLabel })),
});

const start = (productId) => ({ type: "start", productId });
const cloth = (productId) => ({ type: "clothes", productId, clothes });
const verdict = (productId, answer) => ({ type: "verdict", productId, verdict: answer });
const late = (productId) => ({ type: "late", productId });
const pick = (sizeLabel) => ({ type: "size", sizeLabel });
const after = (...actions) => actions.reduce(tryOnReducer, NOTHING_WORN);
const sizeAfter = (...actions) => wearingOf(after(...actions).worn)?.sizeLabel ?? null;

test("처음 사이즈는 추천, 가장 가까운 것, M, 첫 사이즈 순서로 고른다", () => {
  const item = itemOf("S", "M", "L");
  assert.equal(firstSize(item, verdictOf("L", "S")), "L");
  assert.equal(firstSize(item, verdictOf(null, "S")), "S");
  assert.equal(firstSize(item, verdictOf(null)), "M");
  assert.equal(firstSize(item, null), "M"); // 로그인 전이거나 API가 실패했다
  assert.equal(firstSize(item, verdictOf("XL")), "M"); // 3D 옷에 없는 사이즈
  assert.equal(firstSize(itemOf("S", "L"), verdictOf("XL")), "S");
  assert.equal(firstSize(itemOf("S", "L"), null), "S");
  const overlap = verdictOf(null); // 몸 치수 범위가 겹쳐 서버가 하나를 고르지 않았다
  overlap.sizes[0].verdict = overlap.sizes[1].verdict = "fit";
  assert.equal(firstSize(item, overlap), "S");
});

test("추천이 없고 예상 사이즈가 있으면 M보다 먼저 그 사이즈를 입힌다", () => {
  const item = itemOf("S", "M", "L");
  const guess = (...labels) => ({ ...verdictOf(null), estimate: { sizeIds: labels.map((label) => `id-${label}`) } });
  assert.equal(firstSize(item, guess("L")), "L");
  assert.equal(firstSize(item, guess("S", "M")), "S"); // 둘이면 작은 것
  assert.equal(firstSize(itemOf("M", "L"), guess("S", "M")), "M");
  assert.equal(firstSize(itemOf("S", "M", "XL"), guess("L", "XL")), "XL"); // 작은 것이 3D 옷에 없다
  assert.equal(firstSize(item, guess("XL")), "M");
  assert.equal(firstSize(item, { ...verdictOf("S"), estimate: guess("L").estimate }), "S"); // 추천이 먼저다
  const waited = [start("coat"), cloth("coat"), late("coat"), verdict("coat", guess("L"))];
  assert.equal(sizeAfter(...waited), "L");
  assert.equal(sizeAfter(...waited, pick("M")), "M");
});

test("옷과 판정이 어느 쪽이 먼저 와도 둘 다 온 뒤에 입힌다", () => {
  const answer = verdict("coat", verdictOf("L"));
  assert.equal(sizeAfter(start("coat"), cloth("coat")), null);
  assert.equal(sizeAfter(start("coat"), answer), null);
  assert.equal(sizeAfter(start("coat"), cloth("coat"), answer), "L");
  assert.equal(sizeAfter(start("coat"), answer, cloth("coat")), "L");
  assert.equal(sizeAfter(start("coat"), cloth("coat"), verdict("coat", null)), "M");
});

test("판정이 늦으면 M을 먼저 입히고, 도착하면 그 사이즈로 바꾼다", () => {
  const waited = [start("coat"), cloth("coat"), late("coat")];
  assert.equal(sizeAfter(...waited), "M");
  assert.equal(sizeAfter(...waited, verdict("coat", verdictOf("L"))), "L");
  assert.equal(sizeAfter(...waited, verdict("coat", null)), "M");
  // 옷이 판정보다도 늦게 왔다
  assert.equal(sizeAfter(start("coat"), late("coat"), verdict("coat", verdictOf("L")), cloth("coat")), "L");
});

test("직접 고른 사이즈는 늦게 온 판정이나 색상 때문에 바뀌지 않는다", () => {
  const picked = [start("coat"), cloth("coat"), late("coat"), pick("S"), verdict("coat", verdictOf("L"))];
  assert.equal(sizeAfter(...picked), "S");
  assert.equal(sizeAfter(...picked, { type: "color", color: "파랑" }), "S");
});

test("새로고침하면 전에 고른 색상과 사이즈로 입고, 지금은 없는 것이면 처음처럼 고른다", () => {
  const again = (color, sizeLabel) => {
    const { worn } = after({ ...start("coat"), picked: { color, sizeLabel } }, cloth("coat"), verdict("coat", verdictOf("L")));
    return [wearingOf(worn).cloth.color, wearingOf(worn).sizeLabel];
  };
  assert.deepEqual(again("파랑", "S"), ["파랑", "S"]);
  assert.deepEqual(again("파랑", null), ["파랑", "L"]);
  assert.deepEqual(again("초록", "XL"), ["빨강", "L"]);
});

test("다른 옷으로 바꾸면 앞 옷의 판정을 새 옷에 쓰지 않는다", () => {
  const changed = [start("coat"), cloth("coat"), late("coat"), start("vest")];
  const oldAnswer = verdict("coat", verdictOf("L"));
  assert.equal(after(...changed, oldAnswer, cloth("vest")).worn.productId, "coat"); // 새 옷의 판정을 더 기다린다
  assert.equal(sizeAfter(...changed.slice(0, 3), pick("S"), start("vest"), cloth("vest"), verdict("vest", verdictOf("L"))), "L");
  for (const order of [[oldAnswer, cloth("vest"), late("vest")], [cloth("vest"), late("vest"), oldAnswer]]) {
    const state = after(...changed, ...order);
    assert.equal(state.worn.productId, "vest");
    assert.equal(wearingOf(state.worn).sizeLabel, "M");
  }
});

test("새 옷을 입힐 수 있을 때까지 입던 옷을 그대로 두고, 벗으면 비운다", () => {
  const worn = [start("coat"), cloth("coat"), verdict("coat", verdictOf("L"))];
  assert.equal(after(...worn, start("vest")).worn.productId, "coat");
  assert.deepEqual(after(...worn, start(null)), NOTHING_WORN);
  assert.deepEqual(after(...worn, start(null), verdict("coat", verdictOf("S")), cloth("coat")), NOTHING_WORN);
});
