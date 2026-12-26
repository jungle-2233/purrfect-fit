import assert from "node:assert/strict";
import { test } from "node:test";
import { readDog } from "../clothes/test-dogs.mjs";
import { readTones, twoTone } from "./tones.js";

const RED = [0.4, 0.18, 0.07]; // 사진에서 읽은 털색이라고 치는 진한 붉은 갈색(선형)
const CREAM = [0.9, 0.8, 0.65];

/** 부위에 난 털의 원래 색(선형). where는 치수를 맞추기 전 뿌리 자리(m)를 받는다. */
function hairs({ meta, a }, where) {
  const found = [];
  for (let i = 0; i < meta.strands; i += 2) {
    const root = [0, 1, 2].map((k) => (a.root[i * 4 + k] / 65535) * meta.size[k] + meta.lo[k]);
    if (where(...root)) found.push([0, 1, 2].map((k) => (a.col[i * 4 + k] / 255) ** 2));
  }
  assert.ok(found.length > 100, `털이 ${found.length}올뿐이다`);
  return found;
}
const mean = (colors) => [0, 1, 2].map((k) => colors.reduce((sum, c) => sum + c[k], 0) / colors.length);
const far = (a, b) => Math.max(...a.map((v, k) => Math.abs(v - b[k])));

const WHITE_PARTS = {
  볼: (x, y, z) => Math.abs(x) > 0.02 && y > 0.265 && y < 0.295 && z > 0.21 && z < 0.24,
  배: (x, y, z) => Math.abs(x) < 0.02 && y < 0.18 && z > -0.06 && z < 0.03,
  발: (x, y) => y < 0.03,
};
const BACK = (x, y, z) => y > 0.27 && y < 0.31 && z > -0.05 && z < 0.05; // 말린 꼬리 끝의 흰 털은 뺀다

for (const id of ["shiba", "shiba-black"]) {
  const dog = readDog(id);
  const tones = readTones(dog.a.col);
  test(`${id}: 털색을 바꿔도 볼·배·발의 흰 털이 남는다`, () => {
    for (const [name, where] of Object.entries(WHITE_PARTS)) {
      const before = hairs(dog, where);
      const after = before.map((alb) => twoTone(alb, RED, tones));
      assert.ok(far(mean(before), mean(after)) < 0.06, `${name}: ${mean(before)} → ${mean(after)}`);
      assert.ok(mean(after)[2] > 0.5, `${name}가 흰색이 아니다: ${mean(after)}`);
    }
  });
  test(`${id}: 등은 사진의 털색이 된다`, () => {
    const after = mean(hairs(dog, BACK).map((alb) => twoTone(alb, RED, tones)));
    const level = (c) => c.map((v) => v / (c[0] + c[1] + c[2]));
    assert.ok(far(level(after), level(RED)) < 0.05, `${after}`);
  });
  test(`${id}: 흰 털은 사진에서 흰 색을 읽었을 때만 그 색이 된다`, () => {
    const white = hairs(dog, WHITE_PARTS.발).filter((alb) => alb[2] > tones.pale[2]);
    for (const alb of white) assert.ok(far(twoTone(alb, RED, tones), alb) < 0.12);
    assert.ok(far(mean(white.map((alb) => twoTone(alb, RED, tones, CREAM))), CREAM) < 0.15);
  });
}

test("황색과 흰색 사이는 끊기지 않고 고르게 번진다", () => {
  const tones = readTones(readDog("shiba").a.col);
  const steps = Array.from({ length: 21 }, (_, i) => tones.pale.map((v, k) => v + ((tones.deep[k] - v) * i) / 20));
  const after = steps.map((alb) => twoTone(alb, RED, tones));
  for (let i = 1; i < after.length; i++)
    for (let k = 0; k < 3; k++) {
      const drop = after[i - 1][k] - after[i][k];
      assert.ok(drop > 0 && drop < 0.08, `${i}번째 ${drop}`);
    }
});

test("한 가지 색의 강아지는 두 색으로 나누지 않는다", () => {
  for (const id of ["curly-white", "maltese", "maltipoo-wavy", "pomeranian", "chihuahua", "pug"])
    assert.equal(readTones(readDog(id).a.col), null, id);
});
