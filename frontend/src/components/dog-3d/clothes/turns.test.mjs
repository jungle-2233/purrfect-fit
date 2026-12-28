// 오래 걸리는 일을 나눠서 해도 결과가 같고, 급한 일을 먼저 하고, 그사이 화면이 차례를 얻는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { createLine, finish } from "./turns.js";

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
/** 일을 맡기고 끝날 때까지 기다린다 */
const ask = (line, id, rank, run) =>
  new Promise((done, fail) => line.add({ id, rank, run, done: (value, error) => (error ? fail(error) : done(value)) }));

test("쉬지 않고 하거나 나눠서 하거나 결과가 같다", async () => {
  assert.equal(finish(slowJob(4, 1)), 10);
  assert.equal(await ask(createLine(2), 1, 0, slowJob(4, 1)), 10);
});

test("오래 걸리는 일을 하는 동안 다른 일도 차례를 얻는다", async () => {
  let turns = 0,
    done = false;
  const other = () => {
    turns++;
    if (!done) setTimeout(other);
  };
  setTimeout(other);
  await ask(createLine(6), 1, 0, slowJob(6, 10));
  done = true;
  assert.ok(turns >= 4, `${turns}번`);
});

test("하던 일이 있어도 급한 일을 먼저 끝낸다", async () => {
  const line = createLine(2),
    order = [],
    did = (name) => () => order.push(name),
    slow = ask(line, 1, 2, slowJob(20, 2)).then(did("느긋한 일")),
    late = ask(line, 2, 2, slowJob(3, 2)).then(did("나중에 급해진 일"));
  await new Promise((next) => setTimeout(next, 10));
  const quick = ask(line, 3, 0, slowJob(3, 2)).then(did("급한 일"));
  line.hurry(2, 1);
  await Promise.all([slow, late, quick]);
  assert.deepEqual(order, ["급한 일", "나중에 급해진 일", "느긋한 일"]);
});

test("그만두라고 하면 멈추고, 다른 일은 이어서 한다", async () => {
  const line = createLine(2);
  let steps = 0;
  function* job() {
    for (; steps < 50; steps++) yield* slowJob(1, 2);
  }
  line.add({ id: 1, rank: 0, run: job(), done: assert.fail });
  const other = ask(line, 2, 1, slowJob(4, 1));
  await new Promise((next) => setTimeout(next, 10));
  line.drop((id) => id !== 1);
  assert.equal(await other, 10);
  assert.ok(steps < 50, `${steps}번`);
});

test("일하다 난 오류는 done으로 알리고, 다음 일은 그대로 한다", async () => {
  const line = createLine(2);
  function* broken() {
    yield;
    throw new Error("고장");
  }
  const first = ask(line, 1, 0, broken()),
    second = ask(line, 2, 0, slowJob(4, 1));
  await assert.rejects(first, /고장/);
  assert.equal(await second, 10);
});
