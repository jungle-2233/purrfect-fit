// 다른 칸에 빌려줬던 강아지가 보던 모습 그대로 돌아오는지 본다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Motion } from "./motion.js";
import { readBody } from "../clothes/test-dogs.mjs";
import { createUserView } from "./user-view.js";

test("하던 동작을 적어 두면, 그사이 다른 동작을 해도 그 자세에서 이어서 움직인다", () => {
  const { bones } = readBody("shiba").dog.meta,
    [motion, same] = [new Motion(bones), new Motion(bones)],
    run = (one, seconds) => {
      for (let i = 0; i < seconds * 60; i++) one.update(1 / 60);
    };
  for (const one of [motion, same]) {
    one.play("walk");
    run(one, 1);
  }
  const goBack = motion.keep();
  motion.play(null);
  run(motion, 2);
  assert.notDeepEqual([...motion.now], [...same.now]);
  goBack();
  for (const one of [motion, same]) run(one, 0.5);
  assert.deepEqual([...motion.now], [...same.now]);
});

test("빌려주는 동안은 처음 배율로 보이고, 돌아오면 보던 배율이다", () => {
  const element = new EventTarget(),
    view = createUserView(element, { getAzimuthalAngle: () => 0 }, () => {}),
    wheel = Object.assign(new Event("wheel", { cancelable: true }), { deltaMode: 0, deltaY: -200, ctrlKey: false });
  element.dispatchEvent(wheel);
  view.step(1, true);
  const seen = view.zoom;
  assert.ok(seen > 1.2);
  const goBack = view.restart();
  assert.equal(view.zoom, 1);
  const { turn, grow } = view.step(1 / 60, false);
  assert.ok(turn === 0 && grow === 0, "손님이 돌리거나 키운 것으로 세지 않는다");
  goBack();
  assert.equal(view.zoom, seen);
  view.dispose();
});
