// 컷마다 쓰는 모양이 다 있는지, 자른 털이 원래 털의 결을 지키면서 컷의 모양이 되는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { fitDog } from "../animated/fit.js";
import { readDog } from "../clothes/test-dogs.mjs";
import { createBarber } from "./barber.js";
import { earsOf, partsOf, readBody } from "./body.js";
import { readCoat } from "./cut.js";
import { CUTS, FACES, readCut } from "./cuts.js";
import { describe } from "./describe.js";

const COUNT = 12000; // 앞에서부터 이만큼만 잘라 본다. 털은 온몸에 고르게 섞여 있다
const { meta, a } = readDog("curly-white"),
  { K } = meta,
  { reach } = meta.breed,
  fur = { n: COUNT };
for (const name of ["root", "col", "bone", "wgt", "nor", "pts"]) fur[name] = a[name].slice(0, (a[name].length / meta.strands) * COUNT);
const part = partsOf(meta.bones);

/** 털 한 올의 길이(mm)와, 뿌리에서 끝까지 곧게 잰 거리를 길이로 나눈 값(1이면 곧은 털) */
function measure({ root, pts }, i) {
  const long = (root[i * 4 + 3] / 65535) * reach * 1000;
  let run = 0,
    was = [0, 0, 0];
  for (let k = 0; k < K; k++) {
    const v = pts[i * K + k],
      at = [v & 511, (v >>> 9) & 511, (v >>> 18) & 511].map((n) => (n / 255 - 1) * long);
    if (k) run += Math.hypot(...at.map((n, axis) => n - was[axis]));
    was = at;
  }
  return { run, straight: Math.hypot(...was) / (run || 1) };
}
const middle = (list) => list.sort((x, y) => x - y)[Math.floor(list.length / 2)];
/** 부위(0 몸, 2 머리)의 털에서 잰 값의 가운데 */
const typical = (hair, where, key) =>
  middle(Array.from({ length: COUNT }, (_, i) => i).filter((i) => part[fur.bone[i * 4]] === where).map((i) => measure(hair, i)[key]));

function seated() {
  const barber = createBarber({ meta, reach, arrays: a });
  barber.seat(fur, fitDog({}, {}, meta.breed), readCoat(fur, reach, part));
  return barber;
}

test("컷마다 부위의 모양이 다 있다", () => {
  for (const [id, cut] of Object.entries(CUTS)) for (const [name, shape] of Object.entries(readCut(cut))) assert.ok(shape !== undefined, `${id}의 ${name}`);
});

test("짧게 깎으면 몸털이 짧아지고, 하이바컷은 곰돌이컷보다 머리가 크다", async () => {
  const barber = seated(),
    sporting = await barber.cut(CUTS.sporting),
    helmet = await barber.cut(CUTS.helmet),
    teddy = await barber.cut(CUTS.teddy);
  assert.ok(typical(sporting, 0, "run") < typical(fur, 0, "run") * 0.4);
  assert.ok(typical(helmet, 2, "run") > typical(teddy, 2, "run") * 1.2);
});

test("자른 몸털도 원래 털만큼 굽어 있다", async () => {
  const cut = await seated().cut(CUTS.teddy);
  assert.ok(Math.abs(typical(cut, 0, "straight") - typical(fur, 0, "straight")) < 0.03);
});

test("눈과 코 둘레의 털은 자르지 않는다", async () => {
  const cut = await seated().cut(CUTS.helmet),
    nose = [0, 1, 2].map((axis) => a.NoseP.filter((_, i) => i % 3 === axis).reduce((sum, v) => sum + v, 0) / (a.NoseP.length / 3)),
    near = Array.from({ length: COUNT }, (_, i) => i).filter((i) => Math.hypot(...nose.map((v, k) => (fur.root[i * 4 + k] / 65535) * meta.size[k] + meta.lo[k] - v)) < 0.015);
  assert.ok(near.length > 20);
  for (const i of near) assert.ok(Math.abs(measure(cut, i).run - measure(fur, i).run) < 1.5);
});

test("몸과 앞다리가 만나는 곳에서 털 길이가 턱지지 않는다", async () => {
  const cut = await seated().cut(CUTS.sporting), // 몸털은 5mm, 다리털은 18mm
    at = (i, axis) => (fur.root[i * 4 + axis] / 65535) * meta.size[axis] + meta.lo[axis],
    front = Array.from({ length: COUNT }, (_, i) => i).filter((i) => part[fur.bone[i * 4]] < 2 && at(i, 2) > 0.02 && at(i, 1) > 0.05), // 발은 본래 털 길이가 들쑥날쑥하다
    bands = [];
  for (const i of front) (bands[Math.floor(at(i, 1) / 0.01)] ??= []).push(measure(cut, i).run / (measure(fur, i).run || 1));
  const kept = bands.filter((band) => band?.length > 25).map(middle);
  assert.ok(kept.length > 8);
  for (let k = 1; k < kept.length; k++) assert.ok(Math.abs(kept[k] - kept[k - 1]) < 0.3, `${k}번째 높이에서 ${kept[k - 1].toFixed(2)} → ${kept[k].toFixed(2)}`);
});

test("털이 짧은 강아지는 머리에 귀를 묻는 컷에서도 귀가 그대로 있다", () => {
  const hides = (id) => {
    const dog = readDog(id),
      body = readBody(dog, fitDog({}, {}, dog.meta.breed));
    return !!earsOf(body, readCoat(dog.a, dog.meta.breed.reach, partsOf(dog.meta.bones)), CUTS.helmet).hidden;
  };
  assert.deepEqual(["curly-white", "pomeranian", "chihuahua", "pug"].map(hides), [true, true, false, false]);
});

test("다른 컷을 바로 고르면 앞의 컷은 그만두고, 원래 털은 바꾸지 않는다", async () => {
  const before = fur.pts.slice(),
    barber = seated(),
    first = barber.cut(CUTS.teddy),
    second = barber.cut(CUTS.earPop);
  assert.equal(await first, null);
  assert.equal((await second).pts.length, COUNT * K);
  assert.deepEqual(fur.pts, before);
});

test("몸털이 얼마나 굽고 긴지 읽어서 곱슬, 곧은 털, 짧은 털을 가린다", () => {
  const read = (id) => {
    const { meta: { K: points, bones, breed }, a: hair } = readDog(id);
    return describe({ K: points, bones, breed }, hair, breed.reach);
  };
  assert.ok(read("curly-white").curl > 0.15);
  assert.ok(read("pomeranian").curl < 0.05);
  assert.ok(read("pug").mm < 14 && read("pomeranian").mm > 14);
});

test("그대로 두는 부위의 털은 원래 길이이고, 다듬기만 하는 컷은 어느 털도 길게 하지 않는다", async () => {
  const barber = seated(),
    wash = await barber.cut(CUTS.hygiene),
    tidy = await barber.cut(CUTS.feathers);
  for (const where of [0, 2]) assert.ok(Math.abs(typical(wash, where, "run") / typical(fur, where, "run") - 1) < 0.02);
  assert.deepEqual(wash.ears, { hang: 0, size: 1 });
  for (let i = 0; i < COUNT; i += 7) assert.ok(measure(tidy, i).run <= measure(fur, i).run * 1.05 + 0.5, `${i}번째 털`);
});

test("아무리 긴 모양을 골라도 털끝이 담을 수 있는 길이를 넘어 네모나게 잘리지 않는다", async () => {
  const { root } = await seated().cut({ ...CUTS.dandelion, face: { ...FACES.cloud, puff: [2, 2, 2] } });
  let full = 0;
  for (let i = 0; i < COUNT; i++) if (root[i * 4 + 3] >= 65535) full++;
  assert.ok(full < COUNT * 0.002, `${full}올`);
});
