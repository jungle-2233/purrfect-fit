// 뒷발로 긁을 때 다리가 입은 옷을 뚫지 않고, 비키느라 발이 홱 움직이지도 않는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as THREE from "three";
import { Motion } from "../animated/motion.js";
import { besideCloth } from "./beside.js";
import { withKind } from "./kinds.js";
import { pack } from "./pack.js";
import { DOGS, readBody, tubeOf } from "./test-dogs.mjs";

const VEST = withKind(
  JSON.parse(readFileSync(new URL("../../../../public/dress-test/likalika-1650-cream/item.json", import.meta.url))),
);
const HOODED = { ...VEST, parts: { hood: { thickMm: 3, worn: true, color: "#808080" } } };
const DEEP = 0.012; // 공이 옷에 이만큼(m)까지 눌려도 발의 살은 옷 밖에 있다. 공은 털까지 품어 살보다 크다
const JUMP = 0.05; // 발이 한 장면(1/60초)에 움직이는 가장 긴 거리(m)

for (const id of DOGS)
  for (const [name, item] of Object.entries({ 조끼: VEST, "모자 쓴 옷": HOODED }))
    test(`${id}: 긁는 뒷발이 ${name} 밖으로 비켜 간다`, () => {
      const fitted = readBody(id),
        { bones } = fitted.dog.meta,
        { scale, legs, measured } = fitted.fit,
        motion = new Motion(bones);
      motion.resize(
        bones.map((bone) => ({ ...bone, at: fitted.at(bone.at) })),
        scale,
        legs,
        fitted.at([0, 0.272, 0.285]),
      );
      const size = item.sizes.find(({ chestCm }) => chestCm >= measured.chestCm) ?? item.sizes.at(-1),
        { parts, body } = tubeOf(fitted, item, size),
        { pos, bone, wgt } = pack(body, parts),
        geometry = new THREE.BufferGeometry();
      for (const [key, list, width] of [
        ["position", pos, 3],
        ["aBone", bone, 4],
        ["aWgt", wgt, 3],
      ])
        geometry.setAttribute(key, new THREE.BufferAttribute(list, width));
      const beside = besideCloth(geometry, motion.names, scale);
      /** 긁는 동안 다리가 옷에 가장 깊이 들어간 길이와, 발이 한 장면에 가장 멀리 움직인 거리 */
      const watch = (on) => {
        motion.beside = on ? beside : null;
        motion.play("scratch");
        let [deep, far] = [0, 0];
        let was = null;
        for (let frame = 0; frame < 280; frame++) {
          motion.update(1 / 60);
          const [paw, hock] = ["hpawL", "hmetaL"].map((n) => motion.b[n].getWorldPosition(new THREE.Vector3())),
            side = new THREE.Vector3(1, 0, 0).transformDirection(motion.b.chest.matrixWorld);
          if (was) far = Math.max(far, was.distanceTo(paw) / scale);
          was = paw;
          if (motion.pose.scratch < 1) continue;
          beside.follow(motion);
          deep = Math.max(deep, ...[paw, hock].map((p) => beside.push(p, side) / scale));
        }
        return { deep, far };
      };
      const [bare, dodged] = [watch(false), watch(true)];
      assert.ok(bare.deep > DEEP, `비키지 않으면 옷을 뚫어야 하는 시험이다: ${bare.deep}`);
      assert.ok(dodged.deep < DEEP, `다리가 옷에 ${(dodged.deep * 1000).toFixed(1)}mm 들어간다`);
      assert.ok(dodged.far < JUMP, `발이 한 장면에 ${(dodged.far * 1000).toFixed(1)}mm 움직인다`);
    });
