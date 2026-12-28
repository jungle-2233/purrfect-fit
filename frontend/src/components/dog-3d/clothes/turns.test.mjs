// 오래 걸리는 일을 나눠서 해도 결과가 같고, 그사이 화면이 차례를 얻는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { finish, inTurns } from "./turns.js";

/** 한 번에 busy(ms)씩, 모두 times번 걸리는 일 */
function* slowJob(times, busy) {
  let sum = 0;
  for (let i = 1; i <= times; i++) {
    for (const end = performance.now() + busy; performance.now() < end;);
    sum += i;
    yield;
  }
  return sum;
}

test("쉬지 않고 하거나 나눠서 하거나 결과가 같다", async () => {
  assert.equal(finish(slowJob(4, 1)), 10);
  assert.equal(await inTurns(slowJob(4, 1), () => true), 10);
});

test("오래 걸리는 일을 하는 동안 다른 일도 차례를 얻는다", async () => {
  let turns = 0,
    done = false;
  const other = () => {
    turns++;
    if (!done) setTimeout(other);
  };
  setTimeout(other);
  await inTurns(slowJob(6, 10), () => true);
  done = true;
  assert.ok(turns >= 4, `${turns}번`);
});

test("그만두라고 하면 멈추고 null을 돌려준다", async () => {
  let steps = 0;
  function* job() {
    for (; steps < 20; steps++) yield* slowJob(1, 10);
  }
  assert.equal(await inTurns(job(), () => steps < 3), null);
  assert.ok(steps < 6);
});
