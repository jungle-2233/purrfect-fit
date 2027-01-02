// 실행: node --test src/components/dog-3d/headwear/headwear.test.mjs
// 레포에 있는 품종 강아지 모두에게 모자가 만들어지는지, 앞에서 볼 때 눈이 모자에 가려지지 않는지 본다.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import * as THREE from "three";
import { fitDog } from "../animated/fit.js";
import { DOGS, readDog } from "../clothes/test-dogs.mjs";
import { makeCap, makeCone, makeCrown } from "./hats.js";
import { finish } from "../clothes/turns.js";
import { measureHead } from "./head.js";
import { HEADWEAR } from "./items.js";

const MAKERS = { cone: (...all) => finish(makeCone(...all)), cap: makeCap, crown: makeCrown };
const IMAGES = new URL("../../../../public/headwear/", import.meta.url);
const kit = { image: () => new THREE.Texture() };

function headOf(id) {
  const { meta, a } = readDog(id),
    breed = { reach: 0.12, ...meta.breed },
    fur = { n: meta.strands };
  for (const name of ["root", "col", "bone", "wgt", "nor", "pts"]) fur[name] = a[name];
  return measureHead(
    { meta, reach: breed.reach, skin: { pos: a.sPos, idx: a.sIdx, bone: a.sBone, wgt: a.sWgt }, fur, eye: a.EyeP },
    fitDog({}, {}, breed),
  );
}

test("상품에 적은 무늬 그림이 모두 있다", () => {
  for (const { id, texture, bump = "weave.webp", shade, patch, letters } of HEADWEAR)
    for (const name of [texture, bump, shade, patch?.texture, letters].filter(Boolean)) assert.ok(existsSync(new URL(name, IMAGES)), `${id}: ${name}`);
});

for (const dog of ["curly-white", ...DOGS])
  test(`${dog}: 모자가 모두 만들어지고 눈을 가리지 않는다`, () => {
    const head = headOf(dog);
    for (const item of HEADWEAR) {
      const parts = MAKERS[item.kind](head, item, kit);
      assert.ok(parts.length > 0, item.id);
      for (const { mesh, cover } of parts) {
        mesh.updateMatrixWorld(true);
        mesh.traverse((o) => {
          if (o.isMesh) assert.ok(o.geometry.attributes.position.array.length > 0 && o.geometry.attributes.position.array.every(Number.isFinite), item.id);
        });
        if (!cover) continue;
        const ray = new THREE.Raycaster();
        mesh.material.side = THREE.DoubleSide;
        for (const { at, front } of head.eyes) {
          ray.set(new THREE.Vector3(at[0], at[1], front + 1), new THREE.Vector3(0, 0, -1));
          ray.far = 1;
          assert.equal(ray.intersectObject(mesh, true).length, 0, `${item.id}이 눈을 가림`);
        }
      }
    }
  });
