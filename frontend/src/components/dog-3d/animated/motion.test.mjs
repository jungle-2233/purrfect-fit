import assert from "node:assert/strict";
import test from "node:test";
import { readBody } from "../clothes/test-dogs.mjs";
import { Motion } from "./motion.js";

/** 머리가 좌우로 기운 각도(도) */
const lean = (motion) => {
  const at = motion.names.indexOf("head") * 12;
  return (Math.atan2(motion.now[at + 4], motion.now[at + 5]) * 180) / Math.PI;
};
const run = (motion, seconds) =>
  Array.from({ length: seconds * 60 }, () => {
    motion.update(1 / 60);
    return lean(motion);
  });

test("몸털기는 양쪽으로 기울었다가 저절로 끝나 바로 선다", () => {
  const motion = new Motion(readBody("chihuahua").dog.meta.bones);
  motion.play("shake");
  const leans = run(motion, 2);
  assert.ok(Math.max(...leans) > 8 && Math.min(...leans) < -8);

  run(motion, 1);
  assert.equal(motion.action, null);
  assert.equal(motion.shake, 0);
});
