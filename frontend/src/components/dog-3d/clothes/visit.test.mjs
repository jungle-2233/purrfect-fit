// 실행: node --test src/components/dog-3d/clothes/visit.test.mjs
// 친구 강아지의 일꾼은 옷을 만들 때만 와 있고, 만든 옷은 늘 와 있는 일꾼이 만든 것과 같은지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { always, dogWith, hireWorker, item, large, same, setUp, small, until } from "./test-tailor.mjs";

const visit = (dog) => setUp(dog, () => {}, 0, 0, true);
const make = (tailor, size, n) => tailor.make(item, size, () => n, always);

test("옷을 안 입으면 일꾼을 부르지 않고, 입힐 때 불러 다 만들면 보낸다", async (t) => {
  const { workers } = hireWorker(), dog = dogWith(2000), tailor = visit(dog);
  t.after(tailor.close);
  assert.equal(workers.length, 0);
  same(dog, await make(tailor, small, 2000), small);
  same(dog, await make(tailor, large, 2000), large); // 다시 불러도 강아지와 치수를 안다
  assert.deepEqual(workers.map(({ isGone }) => isGone), [true, true]);
  await make(tailor, small, 2000);
  assert.equal(workers.length, 2, "만들어 둔 옷은 그대로 꺼낸다");
});

test("털을 더 심은 뒤에는 처음 받은 털만 보고, 일꾼을 다시 부르지 않는다", async (t) => {
  const { workers } = hireWorker(), dog = dogWith(2000), tailor = visit(dog);
  t.after(tailor.close);
  tailor.wear(await make(tailor, small, 2000));
  Object.assign(dog.fur, dogWith(3000).fur);
  const other = await make(tailor, large, 2000);
  tailor.wear(other);
  assert.equal(other.marked, 2000);
  await until(() => workers.every(({ isGone }) => isGone));
  assert.equal(workers.length, 2);
});

test("만드는 사이에 다른 옷으로 바꾸면 그 옷을 입고, 일꾼을 남기지 않는다", async (t) => {
  const { workers } = hireWorker(), dog = dogWith(2000), tailor = visit(dog);
  t.after(tailor.close);
  let isFirst = true;
  const first = tailor.make(item, small, () => 2000, () => isFirst);
  isFirst = false;
  const second = make(tailor, large, 2000);
  tailor.plan([]); // wear.js가 옷을 갈아입을 때마다 부른다
  assert.equal(await first, null);
  same(dog, await second, large);
  await until(() => workers.every(({ isGone }) => isGone));
});
