import assert from "node:assert/strict";
import { test } from "node:test";
import { keepSmooth } from "./quality.js";

/** 단계마다 한 장면에 걸리는 시간(ms)을 정해 두고 30초 동안 돌린다. */
async function run(cost, { top = 3, loadFails = false } = {}) {
  const dog = {
    level: 0,
    loads: 0,
    setLevel(level) {
      dog.level = level;
    },
    async loadAll() {
      dog.loads += 1;
      if (loadFails) throw new Error("끊김");
    },
  };
  const quality = keepSmooth(() => dog, top, () => {}, new AbortController().signal);
  for (let now = 1; now < 30000; now += cost[dog.level]) {
    quality.measure(cost[dog.level], now);
    await Promise.resolve();
  }
  return dog;
}

test("빠른 기기는 가장 고운 단계까지 올라간다", async () => {
  assert.equal((await run([16.7, 16.7, 16.7, 16.7])).level, 3);
});

test("마지막 단계가 버거우면 한 단계 내려와 머문다", async () => {
  const dog = await run([16.7, 16.7, 16.7, 31]);
  assert.equal(dog.level, 2);
  assert.equal(dog.loads, 1);
});

test("느린 기기는 가장 가벼운 단계에 머물고 나머지 털을 받지 않는다", async () => {
  const dog = await run([33, 40, 70, 300]);
  assert.equal(dog.level, 0);
  assert.equal(dog.loads, 0);
});

test("휴대폰은 매끄러워도 나머지 털을 받지 않는다", async () => {
  const dog = await run([16.7, 16.7, 16.7, 16.7], { top: 2 });
  assert.equal(dog.level, 2);
  assert.equal(dog.loads, 0);
});

test("나머지 털을 못 받으면 바로 아래 단계로 계속 보여 준다", async () => {
  const dog = await run([16.7, 16.7, 16.7, 16.7], { loadFails: true });
  assert.equal(dog.level, 2);
  assert.equal(dog.loads, 1);
});

test("멈춘 화면에서 나머지 털을 못 받으면 바로 아래 단계로 올린다", async () => {
  const dog = {
    level: 0,
    setLevel(level) {
      dog.level = level;
    },
    async loadAll() {
      throw new Error("끊김");
    },
  };
  keepSmooth(() => dog, 3, () => {}, new AbortController().signal).finest();
  await new Promise((done) => setTimeout(done));
  assert.equal(dog.level, 2);
});
