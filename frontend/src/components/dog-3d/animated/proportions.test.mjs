import assert from "node:assert/strict";
import { test } from "node:test";
import { readDog } from "../clothes/test-dogs.mjs";
import { fitDog } from "./fit.js";
import { measureSide, PARTS, readBasis, toRatios } from "./proportions.js";

function load(id) {
  const { meta, a } = readDog(id);
  const fur = { n: meta.strands, root: a.root, pts: a.pts };
  return [{ meta, reach: meta.breed.reach, skin: { pos: a.sPos, idx: a.sIdx }, fur, eye: a.EyeP }, meta.breed];
}
const [shiba, breed] = load("shiba");
const basis = readBasis(shiba, breed);

test("사진 비율이 3D와 같으면 모양이 바뀌지 않는다", () => {
  const same = fitDog({}, toRatios(basis.base, basis), breed);
  for (const part of PARTS) assert.ok(Math.abs(same[part] - basis.usual[part]) < 1e-6, part);
});

test("사진에서 잰 비율이 3D에서도 그 비율로 나온다", () => {
  const seen = { legs: basis.base.legs - 0.06, head: basis.base.head + 0.02, muzzle: basis.base.muzzle + 0.1 };
  const made = measureSide(shiba, fitDog({}, toRatios(seen, basis), breed));
  for (const [part, want] of Object.entries(seen)) assert.ok(Math.abs(made[part] - want) < 0.03, `${part} ${made[part]} ${want}`);
});

test("기준은 강아지 파일에서 나온다: 다리가 짧은 파일이면 기준도 짧아진다", () => {
  const short = readBasis(shiba, { ...breed, ratios: { ...breed.ratios, legs: 0.7 } });
  assert.ok(short.base.legs < basis.base.legs - 0.05);
  const [curly, own] = load("curly-white");
  assert.ok(Math.abs(readBasis(curly, own).base.legs - basis.base.legs) > 0.05);
});

test("못 잰 값과 터무니없는 값은 원래 모양을 쓴다", () => {
  assert.deepEqual(toRatios({ legs: null, tail: null, head: 0.05, muzzle: null }, basis), {});
  assert.deepEqual(toRatios(null, basis), {});
});
