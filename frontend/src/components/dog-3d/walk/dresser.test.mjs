// 실행: node --test src/components/dog-3d/walk/dresser.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { createDresser } from "./dresser.js";

const settled = () => new Promise((done) => setImmediate(done));

/** 옷을 입히라는 부탁을 적어 두고, finish()할 때까지 입는 중인 친구 */
function friend(id) {
  const one = { info: { id }, asked: [], finish: null };
  one.dog = {
    warmClothes: async () => {},
    wear(outfit) {
      one.asked.push(outfit);
      return new Promise((done, fail) => Object.assign(one, { finish: done, fail }));
    },
  };
  return one;
}
function setUp() {
  const outfits = new Map(), leaving = new AbortController();
  return { outfits, dresser: createDresser({ outfitOf: (id) => outfits.get(id) ?? null, redraw() {}, signal: leaving.signal }) };
}

test("한 마리씩 입히고, 입는 사이에 갈아입은 옷은 이어서 입힌다", async () => {
  const { outfits, dresser } = setUp(), [a, b, bare] = ["a", "b", "bare"].map(friend), [knit, coat] = [{}, {}];
  outfits.set("a", knit).set("b", knit);
  dresser.check(() => [a, b, bare]);
  await settled();
  assert.deepEqual([a.asked, b.asked], [[knit], []]);
  outfits.set("a", coat);
  a.finish();
  await settled();
  assert.deepEqual(a.asked, [knit, coat]);
  a.finish();
  await settled();
  b.finish();
  await settled();
  assert.deepEqual([b.asked, bare.asked, dresser.isBusy], [[knit], [], false]);
  outfits.delete("b");
  dresser.check(() => [a, b, bare]);
  await settled();
  assert.deepEqual(b.asked, [knit, null]);
});

test("처음 오는 친구는 입을 때까지 기다리되, 오래 걸리면 먼저 나온다", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { outfits, dresser } = setUp(), [bare, dressed, slow] = ["bare", "dressed", "slow"].map(friend);
  await dresser.greet(bare);
  outfits.set("dressed", {}).set("slow", {});
  const ready = dresser.greet(dressed);
  await settled();
  dressed.finish();
  await ready;
  const late = dresser.greet(slow);
  t.mock.timers.tick(3000);
  await late;
  dresser.check(() => [bare, dressed, slow]);
  assert.equal(slow.asked.length, 1, "입히는 중인 옷을 또 부탁하지 않는다");
});

test("못 입히면 앞의 옷을 벗기고 되풀이하지 않는다", async (t) => {
  t.mock.method(console, "error", () => {});
  const { outfits, dresser } = setUp(), one = friend("a");
  outfits.set("a", {});
  dresser.check(() => [one]);
  await settled();
  one.fail(new Error("그림을 못 받았다"));
  await settled();
  one.finish();
  await settled();
  dresser.check(() => [one]);
  await settled();
  assert.deepEqual(one.asked.slice(1), [null]);
});
