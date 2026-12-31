// 들판에서 던진 공을 물어 와 앞에 내려놓는지, 노는 도중에 돌아가도 공이 공중에 남지 않는지를 본다.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import * as THREE from "three";
import { readBody } from "../clothes/test-dogs.mjs";
import { breedOf } from "./dog-file.js";
import { createGames } from "./games.js";
import { Motion } from "./motion.js";
import { createRunner } from "./running.js";

const FRAME = 1 / 60;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** 화면 폭의 절반이 1.5m로 보이는 들판에서 장난감이 놓일 때까지 기다린 강아지 */
function play() {
  let clock = 0;
  mock.method(performance, "now", () => clock);
  const picture = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }; // 장난감 그림자를 그리는 캔버스
  globalThis.document = { createElement: () => ({ getContext: () => picture }) };
  const { meta } = readBody("shiba").dog, motion = new Motion(meta.bones), { go, settle } = createRunner(() => motion);
  motion.resize(meta.bones, 1, 1, breedOf(meta).mouth);
  motion.roams = true;
  const onBone = (name, p) => {
    const at = motion.names.indexOf(name) * 12, m = motion.now;
    return V(...[0, 4, 8].map((row) => m[at + row] * p.x + m[at + row + 1] * p.y + m[at + row + 2] * p.z + m[at + row + 3]));
  };
  const games = createGames({
    scene: new THREE.Scene(), motion: () => motion, go, onBone, onHearts() {},
    axes: () => ({ side: V(1, 0, 0), near: V(0, 0, 1) }),
    mouth: (ahead = 0, down = 0) => onBone("jaw", V(...breedOf(meta).mouth).add(V(0, -down, ahead))),
    isSeen: () => true,
    halfWide: () => 1.5,
  });
  motion.extra = (P, dt) => {
    if (!games.isPlaying) games.keepNear(dt);
    games.pose(P, dt);
    settle();
  };
  function run(seconds) {
    for (let t = 0; t < seconds; t += FRAME) {
      clock += FRAME * 1000;
      motion.update(FRAME);
      games.update(FRAME);
    }
  }
  /** 공을 잡아 옆으로 던진다 */
  function throwBall() {
    const at = games.spots[0].clone();
    games.grab({ what: "ball", at });
    for (let i = 1; i <= 8; i++) {
      games.drag(V(at.x + i * 0.02, at.y + i * 0.02, at.z));
      run(FRAME);
    }
    games.release();
  }
  run(2);
  return { games, motion, run, throwBall, ball: () => games.spots[0] };
}

test("던진 공을 물어 와 앞에 내려놓는다", () => {
  const { games, motion, run, throwBall, ball } = play();
  throwBall();
  run(1);
  assert.ok(games.isPlaying);
  const far = ball().length();
  assert.ok(far > 0.7, `${far.toFixed(2)}m밖에 안 날아갔다`);
  run(9);
  assert.equal(games.isPlaying, false);
  assert.ok(Math.hypot(motion.at.x, motion.at.z) < 0.05, "던진 자리로 돌아온다");
  assert.ok(ball().distanceTo(V(motion.at.x, 0, motion.at.z)) < 0.6, "공은 강아지 앞에 있다");
});

test("공을 물고 오는 도중에 돌아가면 공은 바닥에 떨어진다", () => {
  const { games, motion, run, throwBall, ball } = play();
  throwBall();
  for (let i = 0; i < 600 && !(motion.holding && ball().y > 0.1); i++) run(FRAME);
  assert.ok(ball().y > 0.1, "공을 물어 올렸다");
  games.stop();
  run(1);
  assert.equal(games.isPlaying, false);
  assert.equal(motion.holding, false);
  assert.ok(ball().y < 0.04, `공이 ${ball().y.toFixed(2)}m 높이에 떠 있다`);
});
