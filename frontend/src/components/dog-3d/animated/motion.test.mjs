import assert from "node:assert/strict";
import test from "node:test";
import { Motion } from "./motion.js";

test("저절로 끝나는 몸짓은 버튼으로 켜고 끄는 동작으로 알리지 않는다", () => {
  const motion = Object.assign(Object.create(Motion.prototype), { lick: 0 });
  motion.play("puzzled");
  assert.equal(motion.acting, "puzzled");
  assert.equal(motion.action, null); // 알리면 화면이 다른 동작을 시킨 줄 알고 먹이던 상품을 비운다
  motion.play("lick");
  assert.equal(motion.action, "lick");
});
