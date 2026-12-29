// 털마다의 표시를 셰이더에 보낼 자료로 옮길 때, 아직 안 본 털을 어떻게 두는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createMarks, firstHairs } from "./marks.js";

const K = 2, // 털 한 올의 점
  FIRST = 3; // 처음 받은 털. 그 뒤의 털은 like의 털을 따라 심었다

/** 강아지 한 마리와 표시를 받을 geometry */
function setUp({ like = [] } = {}) {
  const n = FIRST + like.length,
    dog = { meta: { K }, fur: { n, like: Uint32Array.from(like), pts: Uint32Array.from({ length: n * K }, (_, i) => i) } },
    skin = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(3), 3)),
    fur = new THREE.InstancedBufferGeometry(),
    shapes = new THREE.DataTexture(new Uint32Array(n * K), n * K, 1, THREE.RedIntegerFormat, THREE.UnsignedIntType),
    marks = createMarks({ dog, U: { uPts: { value: shapes } }, fur, skin }),
    hair = (i) => ({
      hide: [...fur.attributes.aHide.array.slice(i * 4, i * 4 + 4)],
      move: [...fur.attributes.aMove.array.slice(i * 4, i * 4 + 4)],
      shape: [...shapes.image.data.slice(i * K, i * K + K)],
    });
  return { dog, marks, hair };
}
/** from번째부터의 털마다 [잘리는 정도, 눕힌 모양(없으면 null)] */
const sheetOf = (from, hairs) => ({
  from,
  to: from + hairs.length,
  hide: Uint8Array.from(hairs.flatMap(([cut, shape]) => [cut, shape ? 1 : 0, 0, 0])),
  move: Uint8Array.from(hairs.flatMap(([cut]) => [cut + 1, cut + 2, cut + 3, 0])),
  press: new Int8Array(hairs.length),
  shapes: Uint32Array.from(hairs.flatMap(([, shape]) => shape ?? [])),
});
const wornWith = (...sheets) => ({ dress: { under: new Uint8Array(1), press: null }, sheets, marked: sheets.at(-1)?.to ?? 0 });
const first = sheetOf(0, [[10, null], [20, [71, 72]], [255, null]]);

test("더 심은 털은 볼 때까지 따라 한 털과 똑같이 두고, 보고 나면 그 털의 값으로 바꾼다", () => {
  const { dog, marks, hair } = setUp({ like: [1, 0, 1] });
  assert.equal(firstHairs(dog.fur), FIRST);
  marks.put(wornWith(first));
  assert.deepEqual(hair(3), hair(1));
  assert.deepEqual(hair(3).shape, [71, 72]);
  assert.deepEqual(hair(4), { ...hair(0), shape: [8, 9] }, "눕지 않는 털은 제 모양 그대로다");
  marks.add(sheetOf(3, [[30, null], [40, [81, 82]], [50, [91, 92]]]));
  assert.deepEqual(hair(3), { hide: [30, 0, 0, 0], move: [31, 32, 33, 0], shape: [6, 7] }, "눕는 털이 아니면 되돌린다");
  assert.deepEqual(hair(4).shape, [81, 82]);
  assert.deepEqual(hair(5).shape, [91, 92]);
});

test("따라 할 털이 없으면 볼 때까지 그리지 않고, 벗으면 모두 처음 모습이다", () => {
  const { marks, hair } = setUp();
  marks.put(wornWith(sheetOf(0, [[10, null]])));
  assert.equal(hair(0).hide[0], 10);
  assert.equal(hair(1).hide[0], 255);
  assert.deepEqual(hair(2).move, [255, 255, 255, 255]);
  marks.put(null);
  for (const i of [0, 1, 2]) assert.deepEqual(hair(i), { hide: [0, 0, 0, 0], move: [0, 0, 0, 0], shape: [i * 2, i * 2 + 1] });
});
