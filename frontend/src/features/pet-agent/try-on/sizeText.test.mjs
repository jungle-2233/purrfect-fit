// 실행: node --test src/features/pet-agent/try-on/sizeText.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import * as labels from "./sizeText.ts";
const { sizeText, withIeyo } = labels;

const part = (verdict, slackCm) => ({ verdict, slackCm });
const FIT = part("fit", 3);
const size = (sizeLabel, parts = {}) => ({ sizeId: `id-${sizeLabel}`, sizeLabel, verdict: "fit", neck: FIT, chest: FIT, back: FIT, ...parts });
const result = (verdict, { recommended = null, closest = null, sizes }) => ({
  verdict,
  recommendedSizeId: recommended && `id-${recommended}`,
  closestSizeId: closest && `id-${closest}`,
  sizes,
});

test("추천이 L이어도 입힌 M의 실측 전후를 표시한다", () => {
  const old = size("M", { verdict: "ambiguous", chest: part("ambiguous", 1) });
  const before = result("fit", { recommended: "L", sizes: [old, size("L")] });
  assert.equal(labels.fittingText(before, "M", 40, true)?.short, "이전 가슴 40cm · M 애매 · 가슴 여유 1cm");
  assert.deepEqual(labels.fittingText(before, "M", 40, true)?.badge, { isSafe: false, text: "M · 가슴 여유 1cm" });
  assert.deepEqual(labels.fittingText(before, "L", 40, true)?.badge, { isSafe: false, text: "L · 가슴 여유 3cm" });
  const after = result("fit", { recommended: "M", sizes: [size("M")] });
  assert.equal(labels.fittingText(after, "M", 38, false)?.short, "가슴 38cm · M 맞음 · 가슴 여유 3cm");
  assert.deepEqual(labels.fittingText(after, "M", 38, false)?.badge, { isSafe: true, text: "M\u00a0잘\u00a0맞아요" });
  assert.equal(labels.fittingText(after, "L", 38, false), null);
  const tight = result("unfit", { sizes: [size("S", { verdict: "unfit", chest: part("unfit", -4) })] });
  assert.equal(labels.fittingText(tight, "S", 38, false)?.badge.text, "S\u00a0작아요");
});

test("카드의 한마디는 판정을 정한 부위와 방향을 말한다", () => {
  const say = (verdict, parts) => labels.fittingText(result(verdict, { sizes: [size("M", { verdict, ...parts })] }), "M").badge.text.replaceAll("\u00a0", " ");
  assert.equal(say("ambiguous", { chest: part("ambiguous", 9) }), "M 조금 커요");
  assert.equal(say("ambiguous", { chest: part("ambiguous", 1) }), "M 조금 작아요");
  assert.equal(say("unfit", { chest: part("unfit", 13), neck: part("ambiguous", 7) }), "M 커요");
  assert.equal(say("ambiguous", { neck: part("ambiguous", 7) }), "M 목이 조금 커요");
  assert.equal(say("unfit", { back: part("unfit", -3) }), "M 등이 짧아요");
  assert.equal(say("unknown", { chest: part("unknown", null) }), "M 확인 필요");
  assert.equal(say("unfit", { neck: part("unfit", null), chest: part("unfit", null), back: part("unknown", null) }), "M 안 맞아요"); // 하네스
});

test("맞으면 추천 사이즈를 알려 준다", () => {
  assert.deepEqual(sizeText(result("fit", { recommended: "M", sizes: [size("S"), size("M")] })), {
    title: "우리 아이 추천 사이즈는 M이에요",
    reason: null,
    short: "M 사이즈를 추천해요",
  });
});

test("안 맞으면 가장 가까운 사이즈를 이유와 함께 알려 준다", () => {
  const large = size("L", { neck: part("ambiguous", 9), chest: part("unfit", -10), back: part("unfit", -3) });
  assert.deepEqual(sizeText(result("unfit", { closest: "L", sizes: [size("S"), large] })), {
    title: "맞는 사이즈가 없어요. 가장 가까운 건 L이에요",
    reason: "가슴이 10cm 작아요, 등이 3cm 짧아요", // 애매한 목은 못 입는 이유가 아니라서 뺀다
    short: "맞는 사이즈가 없어요. L이 가장 가깝지만 가슴이 10cm 작아요, 등이 3cm 짧아요",
  });
});

test("애매하면 애매한 부위를 알려 준다", () => {
  const reasonOf = (parts) => sizeText(result("ambiguous", { closest: "S", sizes: [size("S", parts)] }));
  assert.deepEqual(reasonOf({ neck: part("ambiguous", 11.5) }), {
    title: "맞는지 애매해요. 가장 가까운 건 S예요",
    reason: "목이 11.5cm 남아요",
    short: "S가 가장 가깝지만 목이 11.5cm 남아요",
  });
  assert.equal(reasonOf({ chest: part("ambiguous", 1) }).reason, "가슴 여유가 1cm뿐이에요");
  assert.equal(reasonOf({ chest: part("ambiguous", 0) }).reason, "가슴 여유가 0cm뿐이에요");
});

test("모르거나 판정이 없으면 알려 주지 않는다", () => {
  const sizes = [size("M", { chest: part("unknown", null) })];
  assert.equal(sizeText(null), null);
  assert.equal(sizeText(result("unknown", { sizes })), null);
  assert.equal(sizeText(result("fit", { recommended: "XL", sizes })), null);
});

test("가장 가까운 사이즈는 이유 없이 보여 주지 않는다", () => {
  assert.equal(sizeText(result("unfit", { closest: "M", sizes: [size("M")] })), null);
  assert.equal(sizeText(result("unfit", { sizes: [size("M", { chest: part("unfit", -4) })] })), null);
});

test("사이즈 이름의 끝소리에 맞는 말을 붙인다", () => {
  for (const label of ["M", "L", "XL", "2XL", "SM", "3", "중"]) assert.equal(withIeyo(label), `${label}이에요`);
  for (const label of ["S", "XS", "FREE", "2", "3호", "소"]) assert.equal(withIeyo(label), `${label}예요`);
});
