// 3D 강아지가 없는 화면에서 옷 만들기를 언제 시작하고 언제 그만두는지 본다.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve: (name, context, next) => next(name === "./clothes/hire" ? `${name}.js` : name, context),
});
const { makeEarly } = await import("./earlyOutfits.ts");
hooks.deregister();

const workers = [];
globalThis.window = { matchMedia: () => ({ matches: false }) };
globalThis.Worker = class {
  constructor() {
    Object.assign(this, { orders: [], isOpen: true });
    workers.push(this);
  }
  postMessage(order) {
    this.orders.push(order);
  }
  terminate() {
    this.isOpen = false;
  }
  finish(isFirst = true) {
    this.onmessage({ data: { finished: this.orders.at(-1).turn, isFirst } });
  }
};
const outfit = (productId) => ({ item: { productId, color: "빨강" }, sizeLabel: "M", baseUrl: "" });
const plan = (petId, ...ids) => ({ dogs: [{ baseUrl: `/${petId}/`, look: null }], size: {}, outfits: ids.map(outfit) });
const idsOf = (order) => order.outfits.map(({ item }) => item.productId);

test("옷을 다 만들면 일꾼을 보내고, 만든 옷은 다시 맡기지 않는다", () => {
  makeEarly(plan("콩이", "a", "b"));
  const [worker] = workers;
  makeEarly(plan("콩이", "c", "a"));
  assert.equal(workers.length, 1, "만들고 있는 일꾼에게 이어서 맡긴다");
  worker.onmessage({ data: { finished: 1, isFirst: true } });
  assert.ok(worker.isOpen, "그사이 더 맡겼으면 기다린다");
  worker.finish();
  assert.ok(!worker.isOpen);
  makeEarly(plan("콩이", "a", "b", "c"));
  assert.equal(workers.length, 1);
  makeEarly(plan("콩이", "a", "d"));
  assert.deepEqual(idsOf(workers.at(-1).orders[0]), ["d"]);
  workers.at(-1).finish();
});

test("앞의 강아지를 못 받았으면 다음 화면에서 다시 해 본다", () => {
  makeEarly(plan("보리", "a"));
  workers.at(-1).finish(false);
  const { length } = workers;
  makeEarly(plan("보리", "a"));
  assert.equal(workers.length, length + 1);
  workers.at(-1).finish();
});

test("강아지가 바뀌면 앞 강아지의 일은 그만둔다", () => {
  makeEarly(plan("초코", "a"));
  const worker = workers.at(-1);
  makeEarly(plan("두부", "a"));
  assert.ok(!worker.isOpen);
  assert.ok(workers.at(-1) !== worker);
  workers.at(-1).finish();
});

test("3D 강아지가 나오는 화면에서는 하던 것만 마저 하고, 새로 시작하거나 더 맡기지 않는다", () => {
  const { length } = workers;
  makeEarly(plan("모카", "a"), true);
  assert.equal(workers.length, length, "하던 일이 없으면 시작하지 않는다");
  makeEarly(plan("모카", "a", "b"));
  const worker = workers.at(-1);
  makeEarly(plan("모카", "b"), true);
  assert.equal(worker.orders.at(-1).isLeaving, true);
  makeEarly(plan("모카", "c"), true);
  assert.equal(worker.orders.length, 2);
  makeEarly(plan("모카", "c"));
  assert.equal(worker.orders.length, 3, "다시 다른 화면으로 나오면 이어서 맡긴다");
  worker.finish();
});
