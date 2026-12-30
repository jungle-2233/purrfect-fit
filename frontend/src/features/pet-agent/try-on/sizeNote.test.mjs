// 실행: node --test src/features/pet-agent/try-on/sizeNote.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { sizeNote } from "./sizeText.ts";

const cm = (sizeLabel, more = {}) => ({ sizeId: sizeLabel, sizeLabel, neckCm: 26, chestCm: 40, backCm: 30, ...more });
const judged = (sizeLabel, verdict, more = {}) => {
  const part = { verdict, slackCm: verdict === "unknown" ? null : 3 };
  return { sizeId: sizeLabel, sizeLabel, verdict, neck: part, chest: part, back: part, ...more };
};
const sale = (sizeId, stock) => ({ optionId: `o-${sizeId}`, sizeId, name: sizeId, extraPrice: 0, stock });
const shirt = (more = {}) => ({ sizes: [cm("M")], options: [sale("M", 3)], sizeMeasureType: "garment", ...more });
const FIT = { verdict: "fit", recommendedSizeId: "M", closestSizeId: null, sizes: [judged("M", "fit")] };
const UNKNOWN = { verdict: "unknown", recommendedSizeId: null, closestSizeId: null, sizes: [judged("M", "unknown")] };
const note = (verdict, product, more) => sizeNote({ verdict, product, pet: "콩이", ...more });

test("맞는 사이즈를 살 수 있으면 추천하고, 상품 정보가 없어도 추천은 보여 준다", () => {
  assert.equal(note(FIT, shirt()), "콩이 치수로 M 사이즈를 추천해요");
  assert.equal(note(FIT, undefined), "콩이 치수로 M 사이즈를 추천해요");
});

test("맞는 사이즈가 품절인지 팔지 않는지 나눈다", () => {
  assert.equal(note(FIT, shirt({ options: [sale("M", 0)] })), "콩이에게 맞는 M 사이즈가 품절이에요");
  assert.equal(note(FIT, shirt({ options: [sale("S", 3)] })), "콩이에게 맞는 M 사이즈는 지금 살 수 없어요");
});

test("추천 사이즈를 살 수 없으면 살 수 있는 다른 맞는 사이즈를 추천한다", () => {
  const two = { ...FIT, sizes: [judged("M", "fit"), judged("L", "fit")] };
  const withOptions = (...options) => note(two, shirt({ options }));
  assert.equal(withOptions(sale("M", 0), sale("L", 1)), "M 사이즈는 품절이라 콩이 치수로 L 사이즈를 추천해요");
  assert.equal(withOptions(sale("L", 1)), "M 사이즈는 지금 살 수 없어서 콩이 치수로 L 사이즈를 추천해요");
  assert.equal(withOptions(sale("M", 1), sale("L", 0)), "콩이 치수로 M 사이즈를 추천해요");
  assert.equal(withOptions(sale("M", 0), sale("L", 0)), "콩이에게 맞는 M 사이즈가 품절이에요");
});

test("추천하지 못하는 이유가 옷에 있으면 그 이유를 알려 준다", () => {
  assert.equal(note(UNKNOWN, shirt({ sizes: [cm("M", { neckCm: null })] })), "이 옷은 목둘레 치수가 없어서 추천하기 어려워요");
  assert.equal(note(UNKNOWN, shirt({ sizeMeasureType: null })), "사이즈표의 기준을 알 수 없어서 추천하기 어려워요");
  assert.equal(note({ ...UNKNOWN, sizes: [] }, shirt({ sizes: [] })), "사이즈표가 없는 옷이에요. 입은 크기는 예시예요");
  assert.equal(note(null, undefined, { isGuessed: true }), "사이즈표가 없는 옷이에요. 입은 크기는 예시예요");
  const fit = { verdict: "fit", slackCm: 3 };
  const partly = { ...UNKNOWN, sizes: [judged("S", "unfit"), judged("M", "unknown", { neck: fit, chest: fit })] };
  assert.equal(note(partly, shirt({ sizes: [cm("S"), cm("M", { backCm: null })] })), "이 옷은 일부 사이즈의 등 길이 치수가 없어서 추천하기 어려워요");
});

test("우리 아이 치수가 없으면 넣어야 할 치수만 알려 준다", () => {
  const fit = { verdict: "fit", slackCm: 3 };
  assert.deepEqual(note({ ...UNKNOWN, sizes: [judged("M", "unknown", { neck: fit, back: fit })] }, shirt()), { dogParts: ["가슴둘레"] });
});

test("안 맞는 이유가 있으면 그것을 먼저 보여 주고, 판정이 없으면 비워 둔다", () => {
  const unfit = { verdict: "unfit", recommendedSizeId: null, closestSizeId: "M", sizes: [judged("M", "unfit", { neck: { verdict: "unknown", slackCm: null }, chest: { verdict: "unfit", slackCm: -3 }, back: { verdict: "fit", slackCm: 2 } })] };
  assert.equal(note(unfit, shirt({ sizes: [cm("M", { neckCm: null })] })), "맞는 사이즈가 없어요. M이 가장 가깝지만 가슴이 3cm 작아요");
  assert.equal(note(null, shirt()), null);
});

test("권장 몸 치수와 견준 하네스는 없는 우리 아이 치수, 겹치는 사이즈, 맞는 사이즈가 없는 것을 나누어 알려 준다", () => {
  const part = verdict => ({ verdict, slackCm: null });
  const size = (label, verdict, neck, chest) => judged(label, verdict, { neck: part(neck), chest: part(chest), back: part("unknown") });
  const harness = shirt({ sizes: [cm("S", { backCm: null }), cm("M", { backCm: null })], sizeMeasureType: "body", category: "outdoor" });
  const noNeck = { ...UNKNOWN, sizes: [size("S", "unknown", "unknown", "fit"), size("M", "unknown", "unknown", "fit")] };
  assert.deepEqual(note(noNeck, harness), { dogParts: ["목둘레"] });
  assert.equal(note(noNeck, { ...harness, category: "clothes" }), "사이즈표의 기준을 알 수 없어서 추천하기 어려워요");
  const both = { ...UNKNOWN, sizes: [size("S", "fit", "fit", "fit"), size("M", "fit", "fit", "fit")] };
  assert.equal(note(both, harness), "S, M 사이즈가 모두 맞아요. 판매자 안내를 보고 골라 주세요");
  const none = { ...UNKNOWN, verdict: "unfit", sizes: [size("S", "unfit", "unfit", "fit"), size("M", "unfit", "fit", "unfit")] };
  assert.equal(note(none, harness), "맞는 사이즈가 없어요. 판매자가 안내한 몸 치수 범위를 벗어나요");
  // 맞지 않는 사이즈를 입혀 보여 줄 때는 추천이 아니라 미리보기라고 알린다
  assert.equal(note(none, harness, { wornSize: "M" }), "M 미리보기 · 맞는 사이즈가 없어요. 판매자가 안내한 몸 치수 범위를 벗어나요");
  assert.equal(note(both, harness, { wornSize: "S" }), "S, M 사이즈가 모두 맞아요. 판매자 안내를 보고 골라 주세요");
});
