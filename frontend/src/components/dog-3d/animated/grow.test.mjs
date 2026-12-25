import assert from "node:assert/strict";
import { test } from "node:test";
import { growFur } from "./grow.js";

const K = 9;
const SIZE = 0.1; // 살로 쓸 네모난 판의 한 변(m)
const CELLS = 20;
const meta = { full: 6000, lo: [0, 0, 0], size: [SIZE, SIZE, SIZE], K };
const REACH = 0.12;
const FLAT = 255 | (255 << 9) | (255 << 18); // 움직이지 않은 점

/** 바닥에 놓인 네모난 살. 위(+y)를 본다. */
function makeSkin() {
  const pos = [];
  const nor = [];
  const idx = [];
  const step = SIZE / CELLS;
  for (let z = 0; z <= CELLS; z++)
    for (let x = 0; x <= CELLS; x++) {
      pos.push(x * step, 0.05, z * step);
      nor.push(0, 127, 0, 0);
    }
  for (let z = 0; z < CELLS; z++)
    for (let x = 0; x < CELLS; x++) {
      const a = z * (CELLS + 1) + x;
      idx.push(a, a + CELLS + 1, a + 1, a + 1, a + CELLS + 1, a + CELLS + 2);
    }
  return { pos: new Float32Array(pos), nor: new Int8Array(nor), idx: new Uint32Array(idx) };
}

/** 살의 왼쪽 절반에만 앞(+z)으로 누운 털 1000올 */
function makeFur() {
  const n = 1000;
  const fur = {
    n,
    root: new Uint16Array(n * 4),
    pts: new Uint32Array(n * K),
    col: new Uint8Array(n * 4).fill(128),
    bone: new Uint8Array(n * 4).fill(3),
    wgt: new Uint8Array(n * 4).fill(200),
    nor: new Int8Array(n * 4),
  };
  for (let i = 0; i < n; i++) {
    const x = ((i * 0.618034) % 1) * 0.5;
    const z = (i + 0.5) / n;
    fur.root.set([x * 65535, 0.5 * 65535, z * 65535, 6000], i * 4);
    fur.nor.set([0, 127, 0, 90], i * 4);
    for (let k = 0; k < K; k++) fur.pts[i * K + k] = (FLAT + (Math.round((k / (K - 1)) * 255) << 18) + 2 ** 27 * 20) >>> 0;
  }
  return fur;
}

test("처음 받은 털은 그대로 두고 끝까지 늘린다", async () => {
  const fur = makeFur();
  const grown = await growFur(fur, makeSkin(), meta, REACH);
  assert.equal(grown.n, meta.full);
  for (const k of ["root", "pts", "col", "bone", "wgt", "nor"]) {
    const each = fur[k].length / fur.n;
    assert.equal(grown[k].length, meta.full * each);
    assert.deepEqual(grown[k].slice(0, fur[k].length), fur[k]);
  }
});

test("새 털은 살 위에 나고 옆에 난 털과 같은 쪽으로 눕는다", async () => {
  const grown = await growFur(makeFur(), makeSkin(), meta, REACH);
  for (let i = 1000; i < meta.full; i++) {
    assert.ok(Math.abs(grown.root[i * 4 + 1] - 0.5 * 65535) < 2, "살에서 떨어짐");
    const tip = grown.pts[i * K + K - 1];
    assert.ok(((tip >>> 18) & 511) > 500, "앞으로 눕지 않음");
    assert.equal(grown.bone[i * 4], 3);
  }
});

test("털이 없던 곳에는 심지 않고, 있던 곳에는 빈 데 없이 심는다", async () => {
  const grown = await growFur(makeFur(), makeSkin(), meta, REACH);
  const spots = new Set();
  let bald = 0;
  for (let i = 1000; i < meta.full; i++) {
    const [x, , z] = grown.root.subarray(i * 4);
    if (x > 0.65 * 65535) bald++;
    if (x < 0.5 * 65535) spots.add(`${Math.floor((x / 65535) * 20)},${Math.floor((z / 65535) * 20)}`);
  }
  assert.equal(bald, 0);
  assert.ok(spots.size >= 195, `200칸 가운데 ${spots.size}칸에만 남`);
});

test("화면을 떠나면 심다가 멈춘다", async () => {
  const leaving = new AbortController();
  leaving.abort();
  const many = { ...meta, full: 400000 };
  await assert.rejects(growFur(makeFur(), makeSkin(), many, REACH, leaving.signal), { name: "AbortError" });
});
