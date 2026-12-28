// 옷을 일꾼에게 맡기거나 나눠서 만들어도 한 번에 만든 옷과 똑같은지, 만든 옷을 다시 쓰는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { fitDog } from "../animated/fit.js";
import { always, dogWith, fit, hireWorker, item, large, meta, same, setUp, small, style, until } from "./test-tailor.mjs";

test("일꾼이 만든 옷은 한 번에 만든 옷과 같고, 다시 입을 때는 새로 만들지 않는다", async (t) => {
  const made = hireWorker(),
    dog = dogWith(4000),
    tailor = setUp(dog);
  t.after(tailor.close);
  const one = await tailor.make(item, small, () => 4000, always);
  same(dog, one, small);
  const blue = { ...item, color: "파랑", textureUrl: "blue.webp" };
  assert.ok((await tailor.make(blue, small, () => 4000, always)) === one, "무늬만 다른 색상은 같은 옷 모양을 쓴다");
  assert.equal(made.length, 1);
});

test("미리 만든 옷은 바로 주고, 치수가 바뀌면 새 치수로 다시 만든다", async (t) => {
  const made = hireWorker(),
    dog = dogWith(3000),
    tailor = setUp(dog);
  t.after(tailor.close);
  assert.equal(tailor.plan([{ item, size: large }]).length, 1);
  const one = await tailor.make(item, large, () => 3000, always);
  assert.equal(made.length, 1, "만들고 있던 옷을 그대로 받는다");
  same(dog, one, large);
  assert.equal(tailor.refit(fit, style), false, "치수가 그대로면 버리지 않는다");
  const thin = fitDog({ chestCm: 34 }, {}, { reach: 0.12, ...meta.breed });
  assert.equal(tailor.refit(thin, style), true);
  const next = await tailor.make(item, large, () => 3000, always);
  assert.ok(next !== one);
  same(dog, next, large, { sized: thin });
});

test("입은 뒤에 털을 더 심어도 처음부터 다 본 것과 같다", async (t) => {
  hireWorker();
  const dog = dogWith(2000),
    later = dogWith(5000).fur,
    seen = [],
    tailor = setUp(dog, (marks) => seen.push(marks));
  t.after(tailor.close);
  const one = await tailor.make(item, small, () => 2000, always);
  tailor.wear(one);
  Object.assign(dog.fur, later);
  tailor.refur();
  await until(() => one.marked === 5000);
  assert.ok(seen.length > 0);
  same(dog, one, small, { young: dogWith(2000) });
});

test("일꾼이 멈추거나 일꾼을 못 쓰는 브라우저에서도 같은 옷을 만든다", async (t) => {
  const dog = dogWith(2000);
  hireWorker({ breaks: true });
  const broken = setUp(dog);
  t.after(broken.close);
  same(dog, await broken.make(item, small, () => 2000, always), small);
  delete globalThis.Worker;
  const none = setUp(dog);
  t.after(none.close);
  assert.deepEqual(none.plan([{ item, size: large }]), [], "화면 쪽에서는 미리 만들지 않는다");
  same(dog, await none.make(item, small, () => 2000, always), small);
});

test("만들지 못한 옷은 오류로 알리고, 그사이 다른 옷을 고르면 null을 준다", async (t) => {
  hireWorker();
  const tailor = setUp(dogWith(1000));
  t.after(tailor.close);
  await assert.rejects(tailor.make({ ...item, templateType: "없는 틀" }, small, () => 1000, always));
  let turn = 1;
  const first = tailor.make(item, small, () => 1000, () => turn === 1);
  turn = 2;
  let isMade = false;
  const second = tailor.make(item, large, () => 1000, () => turn === 2);
  second.then(() => (isMade = true));
  assert.equal(await first, null);
  assert.equal(isMade, false, "그만둔 옷은 다음 옷이 될 때까지 기다리지 않고 바로 알린다");
  assert.ok((await second).dress);
});
