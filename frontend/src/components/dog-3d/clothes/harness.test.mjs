// 하네스가 몸이 다른 강아지에서도 적힌 폭 그대로 몸에 얹히고, 목 끈·가슴 끈이 앞다리를 비켜 가는지 본다.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { makeHarness } from "./harness.js";
import { landmarks, skinOf } from "./harness-lines.js";
import { DOGS, readBody } from "./test-dogs.mjs";
import { finish } from "./turns.js";

const CLOTHES = new URL("../../../../public/product-clothes/", import.meta.url);
const read = (folder) => JSON.parse(readFileSync(new URL(`${folder}/item.json`, CLOTHES)));
const HARNESSES = readdirSync(CLOTHES)
  .filter((name) => !name.endsWith(".json"))
  .map(read)
  .filter(({ templateType }) => templateType === "harness");
const KINDS = ["harness-cotton-ivory", "harness-petbeo-sky", "harness-coconutz-navy", "harness-bee"].map(read);
const far = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
const girthOf = (line) => line.reduce((sum, p, k) => sum + far(p, line.at(k - 1)), 0) * 100;

/** 강아지의 가슴이 들어가는 사이즈. 없으면 가장 큰 것 */
const sizeFor = (sizes, chestCm) => sizes.find((size) => chestCm <= size.chestCm) ?? sizes.at(-1);

for (const dog of ["curly-white", ...DOGS])
  test(`${dog}: 하네스 네 가지`, () => {
    const body = readBody(dog),
      { withers, legs } = body,
      bare = skinOf(body, 0),
      { belly } = landmarks(body, bare, { barM: 0.1, widthM: 0.015 }),
      chestCm = girthOf(Array.from({ length: 40 }, (_, k) => bare.at(belly, k * 4)));
    for (const item of KINDS) {
      const size = sizeFor(item.sizes, chestCm),
        name = `${dog} ${item.name} ${size.sizeLabel}`,
        { parts, rims, body: slim } = finish(makeHarness(body, item, size));
      assert.ok(slim.slim && rims.length > 0, name);
      for (const { pos, s, c, cols, rows, edge } of parts) {
        assert.ok([pos, s, c].every((list) => list.every(Number.isFinite)), `${name}: 자리가 없는 점`);
        assert.equal(pos.length, cols * rows * 3, name);
        assert.equal(edge.length, cols * rows * 2, name);
      }
      // 끈은 적힌 폭 그대로다
      const webs = parts.filter(({ layer }) => layer === 0);
      assert.ok(webs.length >= 3, `${name}: 끈 ${webs.length}장`);
      // 몸에 닿는 천은 살 속으로 파고들지 않는다
      for (const { pos } of parts.filter(({ net }) => net))
        for (let v = 0; v < pos.length; v += 3) {
          const p = pos.slice(v, v + 3),
            [s, c, r] = body.polar(...p),
            deep = r - body.read(body.R, Math.min(Math.max(s, 0), body.total), c);
          assert.ok(deep > -0.012 * body.scale, `${name}: 살 속 ${(deep * 1000).toFixed(1)}mm`);
        }
      // 가슴 끈의 배 쪽은 앞다리보다 뒤에, 목 끈의 등 쪽은 어깨보다 앞에 있다
      const marks = landmarks(body, skinOf(body, 0.55), { barM: size.barCm / 100, widthM: size.strapMm / 1000 }),
        at = skinOf(body, 0.55).at;
      assert.ok(at(marks.belly, 0)[2] < Math.min(...legs.map((leg) => leg.z - leg.half)), `${name}: 앞다리에 걸린다`);
      assert.ok(at(marks.nape, 80)[2] > withers[2] - 0.002, `${name}: 목 끈이 어깨 뒤에 있다`);
    }
  });

test("하네스마다 상품 번호, 범위로 적힌 목과 가슴이 있고 등 길이는 비어 있다", () => {
  assert.ok(HARNESSES.length >= KINDS.length);
  for (const { productId, sizes } of HARNESSES) {
    assert.match(productId, /^[0-9a-f-]{36}$/);
    for (const { neckMinCm, neckCm, chestMinCm, chestCm, backCm, barCm } of sizes) {
      assert.ok(neckMinCm < neckCm && chestMinCm < chestCm && barCm > 0);
      assert.equal(backCm, null); // "등길이"로 적힌 값은 강아지의 등이 아니라 등 끈의 길이다
    }
  }
});
