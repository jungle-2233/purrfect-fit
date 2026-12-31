import assert from "node:assert/strict";
import { test } from "node:test";
import { growFur, growTo } from "./grow.js";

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

test("털이 없는 곳에 넓이가 0인 면이 있어도 새 털을 심는다", async () => {
  const skin = makeSkin();
  const corner = skin.idx.at(-1); // 털이 없는 오른쪽 끝
  const flat = { ...skin, idx: new Uint32Array([...skin.idx, corner, corner, corner]) };
  const grown = await growFur(makeFur(), flat, meta, REACH);
  const spots = new Set();
  for (let i = 0; i < meta.full; i++) spots.add(`${grown.root[i * 4]},${grown.root[i * 4 + 2]}`);
  assert.ok(spots.size > meta.full * 0.95, `새 털이 처음 털과 겹쳐 ${spots.size}자리에만 남`);
});

test("화면을 떠나면 심다가 멈춘다", async () => {
  const leaving = new AbortController();
  leaving.abort();
  const many = { ...meta, full: 400000 };
  await assert.rejects(growFur(makeFur(), makeSkin(), many, REACH, leaving.signal), { name: "AbortError" });
});

test("멀리 있는 털을 따라 하지 않는다", async () => {
  // 몸(뼈 3)에서 멀리 떨어진 곳에 다른 뼈(뼈 7)를 따르는 털을 넓게 흩어 둔다. 칸 번호가 우연히 같아도 섞이면 안 된다
  const near = makeFur();
  const far = 30000;
  const n = near.n + far;
  const wide = { ...meta, full: n + 20000, size: [SIZE, 4, 4] };
  const fur = { n };
  for (const k of ["root", "pts", "col", "bone", "wgt", "nor"]) {
    const each = near[k].length / near.n;
    fur[k] = new near[k].constructor(n * each);
    fur[k].set(near[k]);
    for (let i = near.n; i < n; i++) fur[k].copyWithin(i * each, 0, each);
  }
  for (let i = 0; i < n; i++) {
    const [x, y, z] = i < near.n ? [((i * 0.618034) % 1) * 0.5, 0.05, ((i + 0.5) / near.n) * SIZE] : [(i * 0.618034) % 1, 0.5 + ((i * 0.7548777) % 1) * 3.4, ((i * 0.5698403) % 1) * 3.9];
    fur.root.set([x * 65535, (y / 4) * 65535, (z / 4) * 65535], i * 4);
    if (i >= near.n) fur.bone.fill(7, i * 4, i * 4 + 4);
  }
  const grown = await growFur(fur, makeSkin(), wide, REACH);
  let wrong = 0;
  for (let i = n; i < grown.n; i++) if (grown.bone[i * 4] !== 3) wrong++;
  assert.equal(wrong, 0, `새 털 ${wrong}올이 먼 곳의 뼈를 따른다`);
});

test("몇 번에 나눠 심어도 먼저 심은 털은 그대로다", async () => {
  const dog = { skin: makeSkin(), meta: { ...meta, strands: 1000 }, reach: REACH };
  const some = await growTo(makeFur(), 2500, dog);
  assert.equal(some.n, 2500);
  const more = await growTo(some, 4000, dog);
  assert.equal(more.n, 4000);
  assert.equal(more.like.length, 3000);
  assert.ok(more.like.every((parent) => parent < 1000), "새로 심은 털을 또 따라 함");
  for (const k of ["root", "pts", "col", "bone", "wgt", "nor"]) {
    assert.equal(more[k].length / more.n, some[k].length / some.n);
    assert.deepEqual(more[k].slice(0, some[k].length), some[k]);
  }
  assert.notDeepEqual(more.root.slice(1000 * 4, 1010 * 4), more.root.slice(2500 * 4, 2510 * 4), "같은 자리에 또 심음");
});

test("한 번에 끝까지 심으면 나누지 않을 때와 똑같다", async () => {
  const whole = await growFur(makeFur(), makeSkin(), meta, REACH);
  assert.deepEqual(await growTo(makeFur(), meta.full, { skin: makeSkin(), meta: { ...meta, strands: 1000 }, reach: REACH }), whole);
});
