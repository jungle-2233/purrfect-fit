import assert from "node:assert/strict";
import test from "node:test";
import { KINDS, withKind } from "./kinds.js";
import { WEAVES } from "./weave.js";

const item = {
  kind: "coat",
  sizes: [{ sizeLabel: "M", neckCm: 29, chestCm: 39, backCm: 25 }],
  shape: { fabric: { aroundCm: 60 } },
};

test("종류의 기본값 위에 상품에 적힌 값만 덮는다", () => {
  const coat = withKind({ ...item, material: { thicknessMm: 9 }, parts: { buttons: null } });
  assert.equal(coat.templateType, "tshirt");
  assert.equal(coat.material.thicknessMm, 9);
  assert.equal(coat.material.weave, "wool");
  assert.equal(coat.parts.buttons, null);
  assert.ok(coat.parts.lapel);
  assert.equal(coat.shape.fabric.aroundCm, 60);
});

test("사이즈표에 없는 소매만 종류의 비율로 채운다", () => {
  assert.ok(Math.abs(withKind(item).sizes[0].sleeveCm - 25 * KINDS.coat.usual.sleeve) < 1e-9);
  const long = withKind({ ...item, sizes: [{ ...item.sizes[0], sleeveCm: 20 }] });
  assert.equal(long.sizes[0].sleeveCm, 20);
});

test("종류가 없는 상품은 적힌 그대로 쓴다", () => {
  const old = { ...item, kind: undefined };
  assert.equal(withKind(old), old);
});

test("종류마다 틀이 있고, 적힌 옷감의 결이 모두 있다", () => {
  for (const [name, { templateType, material }] of Object.entries(KINDS)) {
    assert.ok(["vest", "tshirt", "poncho"].includes(templateType), name);
    for (const weave of [material.weave, material.trim])
      if (weave) assert.ok(WEAVES[weave], `${name}: ${weave}`);
  }
});

test("소매와 목 높이가 null이면 종류의 비율로 채우고, 0이면 없는 것으로 둔다", () => {
  const sized = (kind, more) => withKind({ ...item, kind, sizes: [{ ...item.sizes[0], ...more }] }).sizes[0];
  assert.ok(Math.abs(sized("knit", { sleeveCm: null }).sleeveCm - 25 * KINDS.knit.usual.sleeve) < 1e-9);
  assert.ok(Math.abs(sized("knit", { collarCm: null }).collarCm - 25 * KINDS.knit.usual.collar) < 1e-9);
  assert.deepEqual([sized("knit", { sleeveCm: 0 }).sleeveCm, sized("knit", { collarCm: 0 }).collarCm], [0, 0]);
});
