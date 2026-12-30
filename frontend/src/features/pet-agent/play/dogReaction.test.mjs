import assert from "node:assert/strict";
import test from "node:test";
import { foodReaction, sizeReaction } from "./dogReaction.ts";

const part = (verdict, slackCm) => ({ verdict, slackCm });
const size = (verdict, chest, neck = part("fit", 3), back = part("fit", 2)) => ({ verdict, neck, chest, back });

test("판정이 맞음일 때만 한 바퀴 돈다", () => {
  assert.equal(sizeReaction(size("fit", part("fit", 4))), "spin");
  assert.equal(sizeReaction(size("ambiguous", part("ambiguous", 1))), "puzzled");
  assert.equal(sizeReaction(size("unknown", part("unknown", null))), "puzzled");
});

test("작으면 몸을 비틀고, 크면 털어 낸다", () => {
  assert.equal(sizeReaction(size("unfit", part("unfit", -3))), "wriggle");
  assert.equal(sizeReaction(size("unfit", part("unfit", 1))), "wriggle"); // 여유가 모자라서 안 맞는 옷
  assert.equal(sizeReaction(size("unfit", part("unfit", 12))), "loose");
  assert.equal(sizeReaction(size("unfit", part("unfit", 12), part("unfit", -1))), "wriggle");
  assert.equal(sizeReaction(size("unfit", part("unfit", null))), "puzzled");
});

test("원료를 확인하지 못한 상품에는 갸웃만 한다", () => {
  assert.equal(foodReaction({ status: "safe" }), "sniff");
  assert.equal(foodReaction({ status: "has" }), "refuse");
  assert.equal(foodReaction({ status: "unknown" }), "puzzled");
  assert.equal(foodReaction({ status: "not_applicable" }), "puzzled");
});
