import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../../", import.meta.url);
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(name === "../clothFit" ? "../clothFit.ts" : name, context);
  },
});
const { orderedOutfit } = await import("./orderedOutfit.ts");

const sizes = ["S", "M", "L"].map((sizeLabel) => ({ sizeLabel }));
const cloth = (color) => ({ color, baseUrl: `/${color}/`, item: { color, sizes } });
const clothes = [cloth("카키"), cloth("오렌지")];

test("주문한 색상과 사이즈를 입힌다", () => {
  const outfit = orderedOutfit(clothes, "오렌지 L");
  assert.equal(outfit.item.color, "오렌지");
  assert.equal(outfit.sizeLabel, "L");
  assert.equal(outfit.baseUrl, "/오렌지/");
});

test("색상 없이 사이즈만 팔면 첫 색상을 그 사이즈로 입힌다", () => {
  const outfit = orderedOutfit(clothes, "S");
  assert.equal(outfit.item.color, "카키");
  assert.equal(outfit.sizeLabel, "S");
});

test("주문한 색상의 3D 옷이 없거나 옷이 아니면 입히지 않는다", () => {
  assert.equal(orderedOutfit(clothes, "네이비 M"), null);
  assert.equal(orderedOutfit([], "20g"), null);
});
