// 실행: node --test src/components/dog-3d/footwear/footwear.test.mjs
// 레포에 있는 품종 강아지 모두의 발에 신발이 만들어지는지, 바닥 밑으로 내려가거나 옆 발의 신발과 겹치지 않는지 본다.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import * as THREE from "three";
import { fitDog } from "../animated/fit.js";
import { DOGS, readDog } from "../clothes/test-dogs.mjs";
import { measureFeet } from "./feet.js";
import { footwearUniforms } from "./footwear.js";
import { FOOTWEAR } from "./items.js";
import { KINDS } from "./shoes.js";

const IMAGES = new URL("../../../../public/footwear/", import.meta.url);

for (const dog of ["curly-white", ...DOGS])
  test(`${dog}: 신발이 모두 발에 맞게 만들어진다`, () => {
    const { meta, a } = readDog(dog),
      feet = measureFeet({ meta, skin: { pos: a.sPos, bone: a.sBone, wgt: a.sWgt } }, fitDog({}, {}, { reach: 0.12, ...meta.breed }));
    assert.equal(feet.length, 4);
    for (const item of FOOTWEAR)
      for (const foot of feet) {
        const used = [],
          kit = { image: (name) => (used.push(name), new THREE.Texture()) },
          { make, top } = KINDS[item.kind],
          all = new THREE.Box3();
        for (const { mesh } of make(foot, item, kit)) {
          assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite), item.id);
          mesh.geometry.computeBoundingBox();
          all.union(mesh.geometry.boundingBox);
        }
        assert.ok(used.every((name) => existsSync(new URL(name, IMAGES))), `${item.id}: ${used}`);
        assert.ok(all.min.y >= 0, `${item.id}이 바닥 밑으로 내려감`);
        assert.ok(all.min.x * foot.side > 0 || all.max.x * foot.side > 0, item.id);
        assert.ok(Math.min(Math.abs(all.min.x), Math.abs(all.max.x)) > 0 && all.min.x * all.max.x > 0, `${item.id}: 두 발의 신발이 겹침`);
        assert.ok(all.max.y > top[1] * foot.long * 0.95, `${item.id}: 신발 목이 낮음`);
        assert.ok(all.max.z > foot.toe && all.min.z < foot.heel + foot.long * 0.05, `${item.id}: 발이 밖으로 나옴`);
      }
  });

test("신발을 신은 적이 없는 강아지의 다리 털은 누르지 않는다", () => {
  for (const shoe of footwearUniforms().uShoe.value) assert.equal(shoe.w, 0);
});
