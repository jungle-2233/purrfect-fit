import assert from "node:assert/strict";
import { test } from "node:test";
import { coarsen, lineUp } from "./crowd.js";

const SIDE = 0.1; // 네모난 살의 한 변(m)
const CELLS = 50;

/** 2mm 사이로 마주 본 얇은 살 두 장(귀처럼). 한 장은 앞, 한 장은 뒤를 본다 */
function makeEar() {
  const pos = [], nor = [], idx = [];
  for (const [z, look] of [[0.001, 127], [-0.001, -127]]) {
    const from = pos.length / 3;
    for (let y = 0; y <= CELLS; y++)
      for (let x = 0; x <= CELLS; x++) {
        pos.push((x / CELLS) * SIDE, (y / CELLS) * SIDE, z);
        nor.push(0, 0, look, 0);
      }
    for (let y = 0; y < CELLS; y++)
      for (let x = 0; x < CELLS; x++) {
        const a = from + y * (CELLS + 1) + x;
        idx.push(a, a + 1, a + CELLS + 1, a + 1, a + CELLS + 2, a + CELLS + 1);
      }
  }
  return { pos: new Float32Array(pos), nor: new Int8Array(nor), idx: new Uint32Array(idx) };
}

/** 앞을 보는 살의 넓이(m²) */
function areaOf({ pos }, idx, isFront) {
  let sum = 0;
  for (let f = 0; f < idx.length; f += 3) {
    const [a, b, c] = [idx[f] * 3, idx[f + 1] * 3, idx[f + 2] * 3];
    if (pos[a + 2] > 0 !== isFront) continue;
    sum += ((pos[b] - pos[a]) * (pos[c + 1] - pos[a + 1]) - (pos[b + 1] - pos[a + 1]) * (pos[c] - pos[a])) / 2;
  }
  return sum;
}

test("살의 세모를 크게 줄여도 넓이는 거의 같다", () => {
  const ear = makeEar(), few = coarsen(ear, 0.006);
  assert.ok(few.length < ear.idx.length / 5, `${few.length / 3}개`);
  for (const isFront of [true, false]) assert.ok(Math.abs(areaOf(ear, few, isFront) / SIDE ** 2 - 1) < 0.12);
});

test("얇은 귀의 앞뒤를 하나로 합치지 않는다", () => {
  const ear = makeEar(), few = coarsen(ear, 0.006);
  for (let f = 0; f < few.length; f += 3) {
    const sides = [0, 1, 2].map((k) => ear.pos[few[f + k] * 3 + 2] > 0);
    assert.ok(sides.every((side) => side === sides[0]));
  }
});

test("털의 차례를 바꿔도 털은 그대로고, 멀리 옮기지 않는다", () => {
  const n = 3000, K = 3, a = { root: new Uint16Array(n * 4), col: new Uint8Array(n * 4), bone: new Uint8Array(n * 4), wgt: new Uint8Array(n * 4), nor: new Int8Array(n * 4), pts: new Uint32Array(n * K) };
  for (let i = 0; i < n; i++) {
    const turn = i * 2.4, y = Math.sin(i * 1.7);
    a.root[i * 4] = i;
    a.nor.set([Math.cos(turn) * Math.sqrt(1 - y * y) * 127, y * 127, Math.sin(turn) * Math.sqrt(1 - y * y) * 127, 0], i * 4);
    for (let k = 0; k < K; k++) a.pts[i * K + k] = i * 10 + k;
  }
  const before = a.nor.slice();
  lineUp(a);
  const seen = new Set();
  let far = 0;
  for (let i = 0; i < n; i++) {
    const was = a.root[i * 4];
    seen.add(was);
    assert.equal(Math.floor(was / 1024), Math.floor(i / 1024));
    assert.deepEqual([...a.nor.subarray(i * 4, i * 4 + 3)], [...before.subarray(was * 4, was * 4 + 3)]);
    for (let k = 0; k < K; k++) assert.equal(a.pts[i * K + k], was * 10 + k);
    if (i && [0, 1, 2].reduce((sum, k) => sum + a.nor[i * 4 + k] * a.nor[i * 4 - 4 + k], 0) < 127 * 127 * 0.5) far++;
  }
  assert.equal(seen.size, n);
  assert.ok(far < n * 0.03, `이웃과 다른 쪽을 보는 털 ${far}올`);
});
