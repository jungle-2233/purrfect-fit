// 어디를 긁어 줘도 네 발이 바닥에 붙어 있는지 본다.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { DOGS, readBody } from "../clothes/test-dogs.mjs";
import { Motion } from "./motion.js";
import { createPetting, placeOf } from "./petting.js";

const FRAME = 1 / 60;
/** 만지는 곳마다 그곳의 살 하나 */
const SKIN = {
  head: { bone: "head", rest: { x: 0.02, y: 0.35, z: 0.2 } },
  chin: { bone: "jaw", rest: { x: 0.02, y: 0.27, z: 0.24 } },
  side: { bone: "spine", rest: { x: 0.06, y: 0.22, z: 0 } },
  back: { bone: "spine", rest: { x: 0.03, y: 0.28, z: 0 } },
  belly: { bone: "spine", rest: { x: 0.03, y: 0.17, z: 0 } },
  rump: { bone: "pelvis", rest: { x: 0.03, y: 0.25, z: -0.1 } },
  paw: { bone: "fpawL", rest: { x: 0.04, y: 0.02, z: 0.1 } },
};
const PAWS = ["fpawL", "fpawR", "hpawL", "hpawR"];

test("옆구리든 배든 긁어 주는 동안 어느 발도 바닥에서 들지 않는다", () => {
  for (const id of ["curly-white", ...DOGS]) {
    const motion = new Motion(readBody(id).dog.meta.bones), petting = createPetting(), hand = new THREE.Vector3();
    const heights = () => PAWS.map((name) => motion.now[motion.names.indexOf(name) * 12 + 7]);
    let skin = null, clock = 0;
    motion.extra = (P, dt) => {
      hand.x = 0.04 * motion.scale * Math.sin((clock += dt) * 12);
      petting.feel(skin, hand, dt, motion.scale);
      petting.pose(P, dt, motion.time);
    };
    motion.update(FRAME);
    const stood = heights();
    for (const [place, one] of Object.entries(SKIN)) {
      skin = one;
      assert.equal(placeOf(one), place);
      for (let t = 0; t < 2; t += FRAME) {
        motion.update(FRAME);
        heights().forEach((y, i) => assert.ok(Math.abs(y - stood[i]) < 0.004 * motion.scale, `${id}: ${place}을 긁을 때 ${PAWS[i]}가 ${((y - stood[i]) * 1000).toFixed(0)}mm 들렸다`));
      }
      assert.ok(petting.glad === 1, "좋아하는 표정은 그대로다");
    }
  }
});
