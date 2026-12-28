// 실행: node --test src/features/pet-agent/fitMarks.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { fitLabels } from "./fitMarks.ts";

const dog = { name: "콩이", neckCm: 22, chestCm: 34.4, backCm: 26 };
const part = (verdict, slackCm) => ({ verdict, slackCm });
const size = (neck, chest, back) => ({ sizeId: "s", sizeLabel: "S", verdict: "fit", neck, chest, back });
const fit = part("fit", 2);

test("다 맞으면 옷을 칠하지 않고 가슴과 등에 라벨만 붙인다", () => {
  const labels = fitLabels(size(fit, fit, part("fit", 0)), dog);
  assert.deepEqual(labels.map(({ part, paint, title, sub }) => [part, paint, title, sub]), [
    ["chest", null, "가슴 딱 맞음", "여유 2cm"],
    ["back", null, "등 딱 맞음", null],
  ]);
});

test("끼는 곳과 남는 곳을 다른 색으로 칠하고 두 치수를 함께 알린다", () => {
  const [neck, chest, back] = fitLabels(size(part("ambiguous", 6), part("unfit", -1.1), part("ambiguous", -1)), dog);
  assert.deepEqual([neck.title, chest.title, back.title], ["목 6cm 남음", "가슴 1.1cm 작음", "등 1cm 짧음"]);
  assert.equal(chest.sub, "콩이 34.4 · 옷 33.3cm");
  assert.equal(fitLabels(size(fit, part("unfit", -1), fit), { ...dog, name: "아주긴이름" })[0].sub, "몸 34.4 · 옷 33.4cm");
  assert.notEqual(neck.paint, chest.paint);
  assert.equal(chest.paint, back.paint);
});

test("여유가 모자란 부위는 남는다고 하지 않고, 비교하지 못한 부위는 뺀다", () => {
  const labels = fitLabels(size(part("unknown", null), part("ambiguous", 1), part("unknown", null)), dog);
  assert.deepEqual(labels.map(({ title }) => title), ["가슴 조금 낌"]);
});
