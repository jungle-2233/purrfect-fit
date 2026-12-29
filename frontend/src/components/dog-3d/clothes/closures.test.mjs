// 끈·버클, 벨크로 덮개, 털 안감이 몸이 다른 강아지에서도 적힌 크기대로 옷 위에 붙는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { COLS } from "./grid.js";
import { withKind } from "./kinds.js";
import { follow, makeNet } from "./net.js";
import { pack } from "./pack.js";
import { DOGS, readBody, tubeOf } from "./test-dogs.mjs";

const PUBLIC = new URL("../../../../public/dress-test/", import.meta.url);
const item = JSON.parse(readFileSync(new URL("kind-mustang/item.json", PUBLIC)));
const PARTS = {
  lapel: null,
  ring: null,
  straps: [
    { atShare: [0, 0.3], widthCm: 2, lengthCm: 12, color: "#c9b08c", buckles: [{ atCm: 1.5 }, { kind: "slide", atCm: -3.5 }] },
    { on: "belly", atShare: [0, 0.8], widthCm: 1.5, lengthCm: 8, color: "#222222" },
  ],
  velcro: [{ atShare: [-11, 0.55], turnDeg: 205, lengthCm: 6, widthCm: 5, pipe: { color: "#efe7da" } }],
  lining: { color: "#f3ead9", neckCm: 2, armCm: 1.2, hemCm: 1.5, lines: [{ from: [0, 0.1], to: [0, 0.9] }] },
};
const at = ({ pos, cols }, r, c) => pos.slice((r * cols + c) * 3, (r * cols + c) * 3 + 3);
const PAST = 0.008; // 끈의 옆이 밑단을 넘어도 되는 거리(m). 도톰하게 솟은 버클은 비스듬히 재면 조금 넘어 보인다
const far = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));

for (const dog of DOGS)
  test(`${dog}: 버클·벨크로·털 안감`, () => {
    const body = readBody(dog),
      dressed = withKind({ ...item, parts: PARTS });
    // 품종의 몸에 가장 가까운 사이즈와 가장 큰 사이즈
    for (const size of [dressed.sizes[1], dressed.sizes.at(-1)]) {
      const { parts } = tubeOf(body, dressed, size),
        name = `${dog} ${size.sizeLabel}`;
      for (const { pos, s, c, cols, rows, edge, tint } of parts) {
        assert.ok(pos.every(Number.isFinite) && s.every(Number.isFinite) && c.every(Number.isFinite), `${name}: 자리가 없는 점`);
        assert.equal(pos.length, cols * rows * 3, name);
        assert.equal(edge.length, cols * rows * 2, name);
        if (tint) assert.equal(tint.length, cols * rows * 4, name);
      }
      // 끈은 적힌 폭 그대로이고, 배 가운데에서 끊기지 않는다
      const webs = parts.filter(({ how, fur }) => how[0] === 3 && !fur),
        wide = (part, r) => far(at(part, r, 1), at(part, r, part.cols - 2)) * 100;
      assert.ok(webs.length >= 4, `${name}: 끈 ${webs.length}장`);
      for (const web of webs)
        for (let r = 0; r < web.rows; r++) {
          const goal = web.tint[0] > 0.5 ? 2 : 1.5;
          assert.ok(Math.abs(wide(web, r) - goal) < 0.12, `${name}: 끈 폭 ${wide(web, r).toFixed(2)}cm`);
        }
      // 딱딱한 부품의 점은 모두 그물의 같은 점들을 같은 무게로 따라간다
      const hard = parts.filter(({ stiff }) => stiff);
      assert.ok(hard.length > 20, `${name}: 버클 조각 ${hard.length}개`);
      if (size === dressed.sizes[1]) {
        const sewn = pack(body, parts),
          nets = [];
        let first = 0;
        for (const part of parts) {
          if (part.net) nets.push({ first, cols: part.cols, rows: part.rows, seam: 0 });
          part.first = first;
          first += part.pos.length / 3;
        }
        const ties = follow(sewn, makeNet(sewn, nets), parts),
          read = (v) => [...ties.near.subarray(v * 4, v * 4 + 4), ...ties.part.subarray(v * 4, v * 4 + 4)].join();
        for (const part of hard) for (let v = 1; v < part.pos.length / 3; v++) assert.equal(read(part.first + v), read(part.first), `${name}: 버클이 휜다`);
      }
      // 털: 목, 밑단, 앞다리 구멍 둘, 등솔기 한 줄, 벨크로 면
      assert.equal(parts.filter(({ fur }) => fur).length, 6, name);
    }
  });

for (const dog of DOGS)
  test(`${dog}: 배 끈이 밑단 밖으로 삐져나오지 않는다`, () => {
    const body = readBody(dog),
      belted = withKind(JSON.parse(readFileSync(new URL("../product-clothes/neckwarmer-padding-gray/item.json", PUBLIC))));
    for (const size of belted.sizes) {
      const { parts } = tubeOf(body, belted, size),
        webs = parts.filter(({ how, fur }) => how[0] === 3 && !fur),
        column = (c) => Math.round(c) % COLS,
        hem = new Float32Array(COLS).fill(Infinity); // 둘레의 칸마다 밑단의 자리. 몸의 자리 s는 목 쪽으로 갈수록 크다
      for (const { net, limb, s, c } of parts)
        if (net && !limb) s.forEach((at, v) => (hem[column(c[v])] = Math.min(hem[column(c[v])], at)));
      assert.ok(webs.length, `${size.sizeLabel}: 끈이 없다`);
      const past = Math.max(...webs.flatMap(({ s, c }) => s.map((at, v) => hem[column(c[v])] - at)));
      assert.ok(past < PAST, `${size.sizeLabel}: 끈이 밑단을 ${(past * 1000).toFixed(1)}mm 넘었다`);
    }
  });
