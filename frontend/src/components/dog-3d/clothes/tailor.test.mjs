// 옷을 일꾼에게 맡기거나 나눠서 만들어도 한 번에 만든 옷과 똑같은지, 만든 옷을 다시 쓰는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fitDog, fitPos } from "../animated/fit.js";
import { Motion } from "../animated/motion.js";
import { beardLine } from "./beard.js";
import { makeBody } from "./body.js";
import { makeDress } from "./dress.js";
import { fitFur } from "./hair.js";
import { withKind } from "./kinds.js";
import { wrap } from "./parcel.js";
import { createTailor } from "./tailor.js";
import { readBody } from "./test-dogs.mjs";
import { finish } from "./turns.js";
import { createWorkroom } from "./workroom.js";

const PUBLIC = new URL("../../../../public/dress-test/", import.meta.url),
  read = (name) => withKind(JSON.parse(readFileSync(new URL(`${name}/item.json`, PUBLIC)))),
  item = read("likalika-1650-cream"),
  [small, large] = [item.sizes[0], item.sizes.at(-1)],
  shorthair = readBody("chihuahua"),
  { meta } = shorthair.dog,
  { fit } = shorthair,
  pose = { nod: 0, earGather: [0, 0], mouth: [0, 0.272, 0.285] },
  style = { curl: 1, long: 1 };

/** 털을 앞에서부터 n올만 심은 강아지 */
function dogWith(n) {
  const from = shorthair.dog.fur,
    fur = { n };
  for (const name of ["root", "col", "bone", "wgt", "nor", "pts"])
    fur[name] = from[name].slice(0, (from[name].length / from.n) * n);
  return { ...shorthair.dog, meta: { ...meta, full: from.n }, fur };
}

/** 쉬지 않고 한 번에 만든 옷과 털의 표시. young = 몸을 잴 때의 강아지. 털은 나중에 더 심을 수 있다 */
function direct(dog, size, { sized = fit, young = dog } = {}) {
  const at = (p) => fitPos(sized, p),
    poser = new Motion(meta.bones);
  poser.resize(meta.bones.map((bone) => ({ ...bone, at: at(bone.at) })), sized.scale, sized.legs, at(pose.mouth));
  const made = finish(makeDress(makeBody(young, sized), poser, item, size)),
    { n } = dog.fur,
    [hide, move, press, laid] = [new Uint8Array(n * 4), new Uint8Array(n * 4), new Int8Array(n), dog.fur.pts.slice()],
    { body, grid, cover, moved } = made.touch;
  beardLine(body); // 수염의 높이도 몸을 잴 때의 털로 한 번만 잰다
  Object.assign(young.fur, dog.fur);
  fitFur(body, grid, cover, dog.fur, laid, { mark: moved, out: move }, style, hide, press, 0, n);
  return { ...wrap(made), hide, move, press, laid };
}

/** 표시를 모아 화면에 보낼 모습으로 만든다 */
function gather(dog, { dress, sheets }) {
  const { n } = dog.fur,
    { K } = meta,
    all = { hide: new Uint8Array(n * 4), move: new Uint8Array(n * 4), press: new Int8Array(n), laid: dog.fur.pts.slice() };
  for (const { from, to, hide, move, press, shapes } of sheets) {
    all.hide.set(hide, from * 4);
    all.move.set(move, from * 4);
    all.press.set(press, from);
    for (let i = from, o = 0; i < to; i++)
      if (hide[(i - from) * 4 + 1]) all.laid.set(shapes.subarray(o, (o += K)), i * K);
  }
  return { dress, ...all };
}

/** 긴 숫자 목록이 똑같은지. assert.deepEqual은 다를 때 긴 비교 글을 만드느라 메모리가 모자라 멈춘다 */
function equal(list, expected, name) {
  assert.equal(list.length, expected.length, `${name}의 길이`);
  assert.equal(list.findIndex((value, i) => value !== expected[i]), -1, `${name}에서 처음 다른 자리`);
}

function same(dog, one, size, when) {
  const expected = direct(dog, size, when),
    { dress, ...marks } = gather(dog, one),
    { attributes, index } = dress.geometry;
  for (const [name, { array }] of expected.geometry.lists) equal(attributes[name].array, array, name);
  equal(index.array, expected.geometry.index, "index");
  equal(dress.picture.image.data, expected.picture.data, "picture");
  for (const name of ["back", "swings"]) assert.deepEqual(dress[name], expected[name]);
  for (const name of ["hide", "move", "press", "laid"]) equal(marks[name], expected[name], name);
}

/** 브라우저의 Worker처럼 자료를 베껴서 주고받는 일꾼. made = 부탁받은 옷 만들기 */
function hireWorker({ breaks = false } = {}) {
  const made = [];
  globalThis.Worker = class {
    constructor() {
      this.receive = createWorkroom((answer) => setTimeout(() => this.onmessage({ data: structuredClone(answer) })), 10);
    }
    postMessage(order) {
      if (order.type === "make") made.push(order);
      const copy = structuredClone(order);
      setTimeout(() => (breaks ? this.onerror(new Error("일꾼이 멈췄다")) : this.receive(copy)));
    }
    terminate() {}
  };
  return made;
}
const always = () => true;
const setUp = (dog, onMarks = () => {}) => {
  const tailor = createTailor({ dog, pose, onMarks, isTouch: false });
  tailor.refit(fit, style);
  return tailor;
};
/** 일꾼이 하던 일을 마칠 때까지 기다린다 */
async function until(ready) {
  for (let i = 0; i < 600 && !ready(); i++) await new Promise((next) => setTimeout(next, 50));
  assert.ok(ready(), "기다려도 끝나지 않았다");
}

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
