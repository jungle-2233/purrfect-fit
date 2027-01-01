// 실행: node --test src/components/dog-3d/walk/scenes.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createGames } from "./games.js";
import { ballAt, carrierOf, KINDS, partOf } from "./scenes.js";

const SMALL = { front: 0.2, back: 0.09, reach: 0.18, scale: 0.7, quick: 1 };
const LARGE = { front: 0.46, back: 0.2, reach: 0.42, scale: 1.6, quick: 2.4 };
const MIDDLE = { front: 0.3, back: 0.13, reach: 0.28, scale: 1, quick: 1.5 };
const playOf = (kind, dogs, more = {}) => ({ id: 1, kind, x: 2, z: -3, yaw: 0.7, hand: 1, dogs, unit: dogs.reduce((sum, { scale }) => sum + scale, 0) / dogs.length, ...more });
const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test("서버와 화면이 같은 놀이를 같은 시간 동안 한다", () => {
  const server = readFileSync(new URL("../../../../../backend/app/walks/play.py", import.meta.url), "utf8").match(/^SECONDS.*$/m)[0];
  const told = Object.fromEntries([...server.matchAll(/"(\w+)": ([\d.]+)/g)].map(([, kind, seconds]) => [kind, Number(seconds)]));
  assert.deepEqual(told, Object.fromEntries(Object.entries(KINDS).map(([kind, { seconds }]) => [kind, seconds])));
});

test("어떤 강아지끼리 놀아도 자리가 정해지고, 달리는 동안 자리가 갑자기 바뀌지 않는다", () => {
  for (const [kind, { seconds, dogs: [least, most] }] of Object.entries(KINDS)) for (const herd of [[SMALL, LARGE, MIDDLE, SMALL, LARGE], [LARGE, SMALL, SMALL, MIDDLE, SMALL], [SMALL, SMALL, SMALL, SMALL, SMALL]]) for (let n = least; n <= most; n++) {
    const play = playOf(kind, herd.slice(0, n));
    for (let i = 0; i < n; i++) {
      let before = null;
      for (let t = -2; t < seconds; t += 0.05) {
        if (kind === "ball" && t > 4.5) play.heldAt ??= 4.5;
        const part = partOf(play, i, t), where = `${kind} ${n}마리 ${i} ${t.toFixed(2)}`;
        for (const value of [part.x, part.z, part.yaw]) assert.ok(value == null || Number.isFinite(value), where);
        for (const value of Object.values(part.want)) assert.ok(Number.isFinite(value), where);
        if (before?.next && part.next) assert.ok(apart(before, part) < 0.05 * 3.2 * play.unit, where);
        before = part;
      }
      assert.equal(partOf(play, i, seconds), null);
      play.heldAt = undefined;
    }
  }
});

test("뒤쫓을 때 앞 강아지와 몸이 겹치지 않는다", () => {
  const dogs = [LARGE, SMALL, MIDDLE, LARGE, SMALL], play = playOf("chase", dogs);
  for (let t = 3.5; t < 6.5; t += 0.1) for (let i = 1; i < dogs.length; i++) {
    const [a, b] = [partOf(play, i - 1, t), partOf(play, i, t)];
    assert.ok(apart(a, b) > (dogs[i - 1].back + dogs[i].front) * 0.85, `${i} ${t}`);
  }
});

test("공은 이어서 날아가 땅에 멈추고, 물던 강아지가 빠지면 다음 강아지가 맡는다", () => {
  const play = playOf("ball", [MIDDLE, SMALL]);
  let before = ballAt(play, 0, 0.03);
  for (let t = 0; t < 4; t += 1 / 60) {
    const now = ballAt(play, t, 0.03);
    assert.ok(now.y >= 0.03 - 1e-9);
    assert.ok(Math.hypot(now.x - before.x, now.y - before.y, now.z - before.z) < 0.12, `${t}`);
    before = now;
  }
  assert.ok(Math.abs(before.y - 0.03) < 1e-9);
  assert.equal(carrierOf({ ...play, gone: [false, false] }), 0);
  assert.equal(carrierOf({ ...play, gone: [true, false] }), 1);
});

/** 시킨 놀이만 기억하는 강아지 */
function fakeDog(id) {
  const dog = { info: { id }, dog: { motion: { rest: { thighL: { y: 0.217 }, tail0: { z: -0.13 } }, scale: 1, reachZ: 0.28 }, mouth: { z: 0.3 } }, now: null };
  dog.player = { join: (next) => { dog.now = next; }, get game() { return dog.now; } };
  return dog;
}

test("한쪽이 움직이면 둘이 하던 놀이는 끝나고, 여럿이 하던 놀이는 남은 강아지끼리 이어 간다", () => {
  const me = fakeDog(null), friends = ["a", "b"].map(fakeDog), games = createGames({ me, findFriend: (id) => friends.find(({ info }) => info.id === id) });
  const next = { id: 1, kind: "chase", x: 0, z: 0, yaw: 0, hand: 1, dogs: [null, "a", "b"], ago: 0 };
  games.start(next);
  assert.ok(me.now && friends.every(({ now }) => now));
  games.quit(null); // 보호자가 움직였다
  assert.equal(me.now, null);
  assert.ok(friends.every(({ now }) => now));
  games.quit("a");
  assert.ok(friends.every(({ now }) => !now));

  games.start({ ...next, id: 2, kind: "sniff", dogs: [null, "a"] });
  games.start({ ...next, id: 3, kind: "sniff", dogs: ["a", "b"] }); // 다른 놀이에 불려 갔다
  assert.equal(me.now, null);
  assert.equal(friends[0].now.play.id, 3);
  games.tick(KINDS.sniff.seconds + 0.1);
  assert.equal(friends[0].now, null);
  games.start({ ...next, id: 4, ago: 60 }); // 이미 끝난 놀이
  assert.equal(me.now, null);
});

test("늦게 불러온 친구는 하던 놀이의 그때부터 들어간다", () => {
  const me = fakeDog(null), late = fakeDog("late"), friends = [], games = createGames({ me, findFriend: (id) => friends.find(({ info }) => info.id === id) });
  games.start({ id: 1, kind: "roll", x: 0, z: 0, yaw: 0, hand: 1, dogs: [null, "late"], ago: 1 });
  games.tick(2);
  games.arrive(late);
  assert.deepEqual([late.now.i, late.now.t], [1, 3]);
});

test("부대끼며 뒹굴 때 한 번에 한 마리씩 넘어지고, 다 구른 다음 거꾸로 되돌아 구르지 않는다", () => {
  const body = { front: 0.3, back: 0.13, reach: 0.3, scale: 1, quick: 1.5 }, play = { kind: "roll", x: 0, z: 0, yaw: 0, unit: 1, hand: 1, dogs: [body, body] };
  const before = [0, 0];
  for (let t = 0; t < KINDS.roll.seconds; t += 0.05) {
    const parts = [0, 1].map((i) => partOf(play, i, t)), turns = parts.map(({ want }) => want.roll ?? 0);
    assert.ok(parts.filter(({ want }) => want.wiggle > 0.5).length < 2);
    turns.forEach((turn, i) => { assert.ok(turn > before[i] - 0.05, `${i} ${t}`); before[i] = turn; });
  }
  assert.deepEqual(before, [1, 1]);
});
