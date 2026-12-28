// 옷 한 벌이 그릴 수 있는 값으로 끝까지 만들어지는지 본다. 값이 하나라도 비면(NaN) 옷이 통째로 안 보인다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Motion } from "../animated/motion.js";
import { makeDress } from "./dress.js";
import { withKind } from "./kinds.js";
import { readBody, tubeOf } from "./test-dogs.mjs";
import { finish } from "./turns.js";

const PUBLIC = new URL("../../../../public/dress-test/", import.meta.url),
  read = (name) => withKind(JSON.parse(readFileSync(new URL(`${name}/item.json`, PUBLIC)))),
  HALF_INFINITE = 0x7c00; // 16비트 소수에서 이 자리가 모두 켜져 있으면 수가 아니다

/** 화면에서처럼 자세를 미리 보는 뼈대까지 갖춰 한 벌을 만든다 */
function dress(body, item, size) {
  const { meta } = body.dog,
    { scale, legs } = body.fit,
    poser = new Motion(meta.bones);
  poser.resize(
    meta.bones.map((bone) => ({ ...bone, at: body.at(bone.at) })),
    scale,
    legs,
    body.at([0, 0.272, 0.285]),
  );
  return finish(makeDress(body, poser, item, size));
}

const small = readBody("chihuahua");

for (const [name, sizeLabel] of [
  ["likalika-1651-beige", "S"], // 판초
  ["kind-hoodie", "S"],
  ["kind-sleeveless", "S"],
  ["likalika-1650-cream", "2XL"], // 두세 사이즈 큰 옷
])
  test(`${name} ${sizeLabel}: 옷 모양과 자세별 자료에 빈 값이 없다`, () => {
    const item = read(name),
      size = item.sizes.find((one) => one.sizeLabel === sizeLabel) ?? item.sizes[0],
      { geometry, picture } = dress(small, item, size);
    for (const [key, { array }] of Object.entries(geometry.attributes))
      assert.ok(array.every(Number.isFinite), key);
    assert.ok(picture.image.data.every((v) => (v & HALF_INFINITE) !== HALF_INFINITE));
    assert.ok(picture.image.data.some((v) => v !== 0));
  });

test("박음질: 천으로 지은 옷에는 땀이 놓이고, 뜨개옷이나 없다고 적힌 옷에는 없다", () => {
  const [hoodie, knit] = [read("kind-hoodie"), read("kind-knit")],
    plain = { ...hoodie, material: { ...hoodie.material, stitch: null } },
    count = (item) => dress(small, item, item.sizes[0]).thread?.instanceCount ?? 0;
  assert.ok(count(hoodie) > 500);
  assert.equal(count(knit), 0);
  assert.equal(count(plain), 0);
});

/** 두 선분이 서로 지나는지. 점은 [가로, 세로] */
function crosses(a, b, c, d) {
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

for (const [dog, name] of [
  ["shih-tzu-trim", "짧은 털 시추"],
  ["shiba", "시바견"],
])
  test(`${name}: 목 뒤가 오목해도 넘긴 모자가 뒤집히지 않는다`, () => {
    const item = read("kind-padding-hood"),
      body = readBody(dog);
    for (const size of item.sizes) {
      const hood = tubeOf(body, item, size).parts.find(({ open, cols }) => open && cols === 81),
        at = (i) => [2, 1].map((k) => hood.pos[(i * hood.cols + 40) * 3 + k]), // 등 가운데 줄을 옆에서 본 자리
        last = hood.rows - 4; // 마지막 세 줄은 입구를 접은 것이다
      for (let i = 0; i < last; i++)
        for (let k = i + 2; k < last; k++)
          assert.ok(
            !crosses(at(i), at(i + 1), at(k), at(k + 1)),
            `${size.sizeLabel}: ${i}번째와 ${k}번째 줄`,
          );
    }
  });
