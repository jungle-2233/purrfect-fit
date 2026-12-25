import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeFabric } from "./fabric.js";
import { spareCloth } from "./loose.js";

const items = ["1428-cream", "1429-blue", "1531-orange", "1650-cream"].map((name) =>
  JSON.parse(readFileSync(new URL(`../../../../public/dress-test/likalika-${name}/item.json`, import.meta.url))),
);

test("옷이 커져도 무늬의 cm는 그대로다", () => {
  for (const { shape, sizes } of items) {
    // 무늬 그림에서 1cm가 차지하는 몫. 큰 그림이 다 들어가는 사이즈끼리는 같아야 한다
    const perCm = sizes
      .map((size) => makeFabric(shape, size))
      .filter((fabric) => fabric.scale === 1)
      .map((fabric) => [fabric.v(6) - fabric.v(5), fabric.u(1, 0.2, 50) - fabric.u(1, 0.18, 50)]);
    assert.ok(perCm.length > 1);
    for (const [down, around] of perCm) {
      assert.ok(Math.abs(down - perCm[0][0]) < 1e-9);
      assert.ok(Math.abs(around - perCm[0][1]) < 1e-9);
    }
  }
});

test("등의 큰 그림은 작은 사이즈에서도 밑단 띠 앞에서 끝난다", () => {
  for (const { shape, sizes } of items)
    for (const size of sizes) {
      const { scale } = makeFabric(shape, size);
      assert.ok(shape.fabric.motifCm * scale <= size.backCm * (1 - (shape.hemBand ?? 0)) + 1e-9);
    }
});

test("맞거나 작은 옷은 헐렁한 옷으로 보지 않는다", () => {
  const rows = (v) => new Float32Array(40).fill(v);
  assert.equal(spareCloth(rows(0.4), rows(0.42), 0.41).loose, false);
  assert.equal(spareCloth(rows(0.42), rows(0.42), 0.41).loose, false);
  assert.equal(spareCloth(rows(0.5), rows(0.42), 0.41).loose, true);
});
