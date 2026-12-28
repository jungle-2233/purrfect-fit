// 앞서 들어왔을 때 만들어 둔 옷을 다시 쓰는지, 다시 쓴 옷이 새로 만든 옷과 똑같은지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import { fitDog } from "../animated/fit.js";
import { hashOf } from "./hash.js";
import { createTailor } from "./tailor.js";
import { always, dogWith, fit, hireWorker, item, same, setUp, small, style, until } from "./test-tailor.mjs";

/** 브라우저 대신 메모리에 두는 shelf.js */
function memoryShelf() {
  const clothes = new Map(),
    watchers = [];
  return {
    clothes,
    version: "첫 코드",
    take: async (name) => structuredClone(clothes.get(name)),
    put(name, made) {
      clothes.set(name, structuredClone(made));
      for (const tell of watchers) tell(name);
    },
    saved: async () => {},
    onPut: (tell) => watchers.push(tell),
  };
}
const make = (tailor, n = 3000) => tailor.make(item, small, () => n, always);

test("다시 들어오면 만들어 둔 옷을 꺼내 입고, 새로 만든 옷과 똑같다", async (t) => {
  const shelf = memoryShelf(),
    dog = dogWith(3000);
  hireWorker({ shelf });
  const first = setUp(dog);
  await make(first);
  first.close();
  assert.equal(shelf.clothes.size, 1);
  const [name] = shelf.clothes.keys();
  shelf.clothes.get(name).isKept = true;
  const { sent } = hireWorker({ shelf }),
    again = setUp(dog);
  t.after(again.close);
  same(dog, await make(again), small);
  assert.equal(sent[0].isKept, true, "만들지 않고 꺼낸다");
});

test("털이 다르거나, 치수가 다르거나, 옷을 만드는 코드가 바뀌면 꺼내지 않고 새로 만든다", async (t) => {
  const shelf = memoryShelf(),
    dog = dogWith(2000);
  const wear = async (now, sized = fit) => {
    hireWorker({ shelf });
    const tailor = createTailor({ dog: now, pose: { nod: 0, earGather: [0, 0], mouth: [0, 0.272, 0.285] }, onMarks() {}, isTouch: false });
    t.after(tailor.close);
    tailor.refit(sized, style);
    await make(tailor, 2000);
    return shelf.clothes.size;
  };
  assert.equal(await wear(dog), 1);
  assert.equal(await wear(dogWith(2000)), 1, "같은 강아지면 하나만 둔다");
  const shorn = dogWith(2000);
  shorn.fur.root = shorn.fur.root.map((v, i) => (i % 4 === 3 ? v / 2 : v)); // 털 길이를 반으로
  assert.equal(await wear(shorn), 2);
  assert.equal(await wear(dog, fitDog({ chestCm: 34 }, {}, { reach: 0.12, ...dog.meta.breed })), 3);
  shelf.version = "고친 코드";
  assert.equal(await wear(dog), 4);
});

test("만드는 사이에 털을 자르면 그 옷은 두지 않는다", async (t) => {
  const shelf = memoryShelf(),
    dog = dogWith(2000);
  hireWorker({ shelf });
  const tailor = setUp(dog);
  t.after(tailor.close);
  const first = make(tailor, 2000);
  Object.assign(dog.fur, { n: 2001, pts: dogWith(2001).fur.pts.map((v) => v ^ 1) }); // 털 자료가 바뀌었다
  tailor.refur();
  await first;
  assert.equal(shelf.clothes.size, 0);
});

test("다른 화면에서 만들던 옷이 먼저 되면 만들기를 그만두고 그 옷을 입는다", async (t) => {
  const dog = dogWith(3000),
    [done, shelf] = [memoryShelf(), memoryShelf()];
  hireWorker({ shelf: done });
  const other = setUp(dog);
  const expected = await make(other);
  other.close();
  const { sent } = hireWorker({ shelf }),
    tailor = setUp(dog);
  t.after(tailor.close);
  const coming = make(tailor);
  await new Promise((next) => setTimeout(next, 100)); // 이미 만들기 시작했다
  assert.equal(sent.length, 0);
  const [[name, made]] = done.clothes;
  shelf.put(name, { ...made, isKept: true });
  const one = await coming;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].isKept, true);
  assert.equal(one.marked, expected.marked);
  same(dog, one, small);
});

test("강아지가 처음 뜰 때 보이는 털까지 보면 먼저 입히고, 나머지는 이어서 본다", async (t) => {
  const shelf = memoryShelf(),
    dog = dogWith(45000),
    { sent } = hireWorker({ shelf }),
    tailor = setUp(dog);
  t.after(tailor.close);
  const one = await make(tailor, 40000);
  assert.equal(one.marked, 40000);
  await until(() => one.marked === 45000);
  assert.deepEqual(sent.map(({ isMore = false }) => isMore), [true, false]);
  same(dog, one, small);
  const [{ marks }] = shelf.clothes.values();
  assert.deepEqual(marks.map(({ from, to }) => [from, to]), [[0, 40000], [40000, 45000]], "다 본 것을 둔다");
});

test("한 글자나 숫자 하나만 달라도 이름이 다르고, 목록이 놓인 자리는 상관없다", () => {
  const list = Uint8Array.from({ length: 1003 }, (_, i) => i * 7),
    moved = new Uint8Array(1010);
  moved.set(list, 3);
  assert.equal(hashOf([list]), hashOf([moved.subarray(3, 1006)]));
  assert.notEqual(hashOf([list]), hashOf([list.with(1002, 0)]));
  assert.notEqual(hashOf(["ab", "c"]), hashOf(["a", "bc"]));
  assert.notEqual(hashOf([new Uint8Array(3)]), hashOf([new Uint8Array(4)]));
});
