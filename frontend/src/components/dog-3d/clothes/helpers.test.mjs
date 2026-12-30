// 여러 벌을 미리 만들 때 일꾼들이 나눠 만든 옷도 한 번에 만든 옷과 같은지, 누른 옷을 먼저 만드는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { helpersFor } from "./room.js";
import { always, dogWith, hireWorker, item, large, same, setUp, small, until } from "./test-tailor.mjs";

const middle = item.sizes[1],
  three = [small, middle, large].map((size) => ({ item, size })),
  count = (worker, type) => worker.orders.filter((order) => order.type === type).length;

test("일을 고르게 나눠 맡고, 누가 만들어도 한 번에 만든 옷과 같다", async (t) => {
  const { workers } = hireWorker(),
    dog = dogWith(2000),
    tailor = setUp(dog, () => {}, 2);
  t.after(tailor.close);
  assert.equal(tailor.plan(three).length, 3);
  assert.deepEqual(workers.map((worker) => count(worker, "make")), [1, 1, 1]);
  assert.equal(tailor.isCrowded(), true);
  for (const { size } of three) same(dog, await tailor.make(item, size, () => 2000, always), size);
  await until(() => !tailor.isCrowded());
});

test("누른 옷을 만드는 동안 다른 일꾼은 쉬고, 다 만들면 이어서 한다", async (t) => {
  const { workers } = hireWorker(),
    dog = dogWith(2000),
    tailor = setUp(dog, () => {}, 2),
    resting = () => workers.map(({ orders }) => orders.findLast(({ type }) => type === "rest")?.on ?? false);
  t.after(tailor.close);
  tailor.plan(three);
  const pressed = tailor.make(item, middle, () => 2000, always);
  assert.deepEqual(resting(), [true, false, true]);
  assert.ok((await pressed).dress);
  assert.deepEqual(resting(), [false, false, false]);
});

test("마우스를 올린 옷은 혼자 먼저 만들고, 다른 옷에 올리면 그 옷으로 바꾼다", async (t) => {
  const { workers, sent } = hireWorker(),
    tailor = setUp(dogWith(2000), () => {}, 2),
    resting = () => workers.map(({ orders }) => orders.findLast(({ type }) => type === "rest")?.on ?? false),
    aimAt = (size) => tailor.plan([{ item, size, outfit: { isAimed: true } }, ...three.filter((one) => one.size !== size)]);
  t.after(tailor.close);
  tailor.plan(three);
  aimAt(large);
  assert.deepEqual(resting(), [true, true, false]);
  aimAt(middle);
  assert.deepEqual(resting(), [true, false, true]);
  await until(() => sent.length);
  assert.equal(sent[0].id, 2, "마우스를 올린 옷이 가장 먼저 된다");
  assert.deepEqual(resting(), [false, false, false]);
});

test("나눠 맡은 일꾼이 만든 옷도, 털을 더 심으면 나머지 털까지 처음부터 다 본 것과 같다", async (t) => {
  const { workers } = hireWorker(),
    dog = dogWith(2000),
    later = dogWith(5000).fur,
    tailor = setUp(dog, () => {}, 2);
  t.after(tailor.close);
  tailor.plan(three);
  const one = await tailor.make(item, large, () => 2000, always);
  assert.equal(count(workers[2], "make"), 1);
  tailor.wear(one);
  Object.assign(dog.fur, later);
  tailor.refur();
  await until(() => one.marked === 5000);
  assert.equal(count(workers[2], "make"), 1, "더 심은 털은 첫 일꾼만 본다");
  same(dog, one, large, { young: dogWith(2000) });
});

test("미용해서 털 모양이 바뀌면 만들어 둔 옷을 버리고, 누가 만들어도 새 털에 맞춰 만든다", async (t) => {
  const { workers } = hireWorker(),
    dog = dogWith(2000),
    tailor = setUp(dog, () => {}, 2);
  t.after(tailor.close);
  const long = await tailor.make(item, small, () => 2000, always);
  dog.fur.root = dog.fur.root.map((value, at) => (at % 4 === 3 ? value * 0.4 : value));
  dog.fur.pts = dog.fur.pts.slice();
  assert.equal(tailor.refur(), true);
  assert.equal(tailor.refur(), false, "같은 털이면 다시 버리지 않는다");
  tailor.plan(three);
  const short = await tailor.make(item, small, () => 2000, always);
  assert.ok(short !== long);
  for (const { size } of three) same(dog, await tailor.make(item, size, () => 2000, always), size);
  assert.ok(workers.slice(1).some((worker) => count(worker, "make") > 0));
});

test("할 일이 없으면 나눠 맡던 일꾼을 보내고, 그 뒤에도 옷을 만든다", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { workers, sent } = hireWorker(),
    dog = dogWith(1000),
    tailor = setUp(dog, () => {}, 2);
  t.after(tailor.close);
  /** 일꾼들이 부탁을 다 마칠 때까지 시계를 조금씩 돌린다 */
  const work = async () => {
    for (let i = 0; i < 20000 && sent.length < three.length; i++) {
      t.mock.timers.tick(1);
      await Promise.resolve();
    }
  };
  tailor.plan(three);
  await work();
  assert.deepEqual(workers.map(({ isGone }) => isGone), [false, false, false]);
  t.mock.timers.tick(20000);
  assert.deepEqual(workers.map(({ isGone }) => isGone), [false, true, true]);
  t.mock.timers.reset();
  const other = { ...item, mark: "아직 안 만든 옷" };
  assert.ok((await tailor.make(other, small, () => 1000, always)).dress);
});

test("일꾼 하나가 멈춰도 같은 옷을 만든다", async (t) => {
  hireWorker({ breaks: true });
  const dog = dogWith(2000),
    tailor = setUp(dog, () => {}, 2);
  t.after(tailor.close);
  same(dog, await tailor.make(item, small, () => 2000, always), small);
  assert.equal(tailor.isCrowded(), false);
});

test("일꾼을 더 두는 것은 메모리와 코어가 넉넉한 컴퓨터뿐이다", () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, "navigator"),
    count = (isTouch, hardwareConcurrency, deviceMemory) => {
      Object.defineProperty(globalThis, "navigator", { value: { hardwareConcurrency, deviceMemory }, configurable: true });
      return helpersFor(isTouch);
    };
  assert.deepEqual([count(false, 12, 8), count(false, 12), count(false, 6, 8)], [2, 2, 1]);
  assert.deepEqual([count(false, 4, 8), count(false, 12, 4), count(true, 8, 8)], [0, 0, 0]);
  Object.defineProperty(globalThis, "navigator", real);
});
