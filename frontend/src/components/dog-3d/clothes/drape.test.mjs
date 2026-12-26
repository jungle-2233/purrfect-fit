// 옷에 닿는 긴 털이 옷을 뚫지 않고, 길이를 지키며 겉면을 따라 눕는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { makeClothGrid } from "./cloth-grid.js";
import { drape } from "./drape.js";

const K = 9;
const LONG = 0.08; // 털 길이(m)

/** 앞뒤로 긴 통 모양의 옷. 반지름 5cm */
function pipe() {
  const [around, along, r] = [48, 24, 0.05],
    cloth = { pos: [], nor: [], edge: [], tint: [], index: [] };
  for (let j = 0; j <= along; j++)
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * 2 * Math.PI;
      cloth.pos.push(Math.sin(a) * r, Math.cos(a) * r, (j / along - 0.5) * 0.2);
      cloth.nor.push(Math.sin(a), Math.cos(a), 0);
      cloth.edge.push(1, 9);
      cloth.tint.push(0, 0, 0, 0);
      if (i === around || j === along) continue;
      const e = j * (around + 1) + i;
      cloth.index.push(e, e + 1, e + around + 1, e + 1, e + around + 2, e + around + 1);
    }
  return makeClothGrid(cloth, []);
}

const grid = pipe();

/** from에서 heading 쪽으로 곧게 뻗은 털 */
const hair = (from, heading) =>
  Float64Array.from(
    { length: K * 3 },
    (_, n) => from[n % 3] + ((heading[n % 3] * LONG) / (K - 1)) * ((n / 3) | 0),
  );

for (const [name, from, heading] of [
  ["위에서 똑바로 떨어지는 털", [0.01, 0.07, 0], [0, -1, 0]],
  ["비스듬히 스치는 털", [0.03, 0.06, -0.03], [0.3, -0.7, 0.648]],
  ["옆에서 부딪치는 털", [0.08, 0.01, 0], [-1, 0, 0]],
])
  for (const rise of [0, 1])
    test(`${name}은 옷 밖에 눕는다 (rise ${rise})`, () => {
      const P = hair(from, heading);
      assert.equal(drape(P, K, grid, rise), K - 1);
      for (let k = 1; k < K; k++) {
        const [a, b] = [P.subarray(k * 3 - 3, k * 3), P.subarray(k * 3, k * 3 + 3)];
        assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) - LONG / (K - 1)) < 1e-6);
        assert.equal(grid.cross(...a, ...b), -1, `${k}번째 마디가 옷을 지난다`);
        assert.ok(Math.hypot(b[0], b[1]) > 0.049, `${k}번째 점이 옷 안에 있다`);
      }
    });

test("옷에 안 닿는 털은 그대로다", () => {
  const P = hair([0.01, 0.07, 0], [0, 1, 0]),
    before = P.slice();
  drape(P, K, grid, 0.5);
  assert.ok(P.every((v, n) => Math.abs(v - before[n]) < 1e-9));
});
