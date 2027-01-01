// 일꾼이 만든 옷을 한 번에 만든 옷과 견주는 테스트에서 함께 쓰는 것들. 여러 테스트 파일이 가져다 쓴다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitPos } from "../animated/fit.js";
import { Motion } from "../animated/motion.js";
import { fringeOf } from "./beard.js";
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
  read = (name) => withKind(JSON.parse(readFileSync(new URL(`${name}/item.json`, PUBLIC))));
export const item = read("likalika-1650-cream"),
  [small, large] = [item.sizes[0], item.sizes.at(-1)],
  shorthair = readBody("chihuahua"),
  { meta } = shorthair.dog,
  { fit } = shorthair,
  pose = { nod: 0, earGather: [0, 0], mouth: [0, 0.272, 0.285] },
  style = { curl: 1, long: 1 };

/** 털을 앞에서부터 n올만 심은 강아지 */
export function dogWith(n) {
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
  fringeOf(body); // 수염이 끝나는 모양도 몸을 잴 때의 털로 한 번만 잰다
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

/** 만든 옷이 한 번에 만든 옷과 숫자 하나까지 같은지 */
export function same(dog, one, size, when) {
  const expected = direct(dog, size, when),
    { dress, ...marks } = gather(dog, one),
    { attributes, index } = dress.geometry;
  for (const [name, { array }] of expected.geometry.lists) equal(attributes[name].array, array, name);
  equal(index.array, expected.geometry.index, "index");
  equal(dress.picture.image.data, expected.picture.data, "picture");
  for (const name of ["back", "swings"]) assert.deepEqual(dress[name], expected[name]);
  for (const name of ["hide", "move", "press", "laid"]) equal(marks[name], expected[name], name);
}

/**
 * 브라우저의 Worker처럼 자료를 베껴서 주고받는 일꾼
 * @param shelf 만든 옷을 두는 곳(shelf.js)
 * @returns 부탁받은 옷 만들기. 부탁마다 sent에 받은 답을 모은다. workers에는 부른 일꾼마다 받은 부탁(orders)과 돌려보냈는지(isGone)를 적는다
 */
export function hireWorker({ breaks = false, shelf = null } = {}) {
  const made = Object.assign([], { sent: [], workers: [] });
  globalThis.Worker = class {
    orders = [];
    isGone = false;
    constructor() {
      made.workers.push(this);
      const answer = (data) => {
        made.sent.push(data);
        this.onmessage({ data });
      };
      this.receive = createWorkroom((data) => setTimeout(answer, 0, structuredClone(data)), 10, shelf);
    }
    postMessage(order) {
      this.orders.push(order);
      if (order.type === "make") made.push(order);
      const copy = structuredClone(order);
      setTimeout(() => (breaks ? this.onerror(new Error("일꾼이 멈췄다")) : this.receive(copy)));
    }
    terminate() {
      this.isGone = true;
    }
  };
  return made;
}
export const always = () => true;
/** 치수까지 정한 tailor. 일꾼의 수는 시험하는 컴퓨터와 상관없게 정해 둔다 */
export const setUp = (dog, onMarks = () => {}, helperCount = 0, spareCount = 0, isGuest = false) => {
  const tailor = createTailor({ dog, pose, onMarks, isTouch: false, helperCount, spareCount, isGuest });
  tailor.refit(fit, style);
  return tailor;
};
/** 일꾼이 하던 일을 마칠 때까지 기다린다 */
export async function until(ready) {
  for (let i = 0; i < 600 && !ready(); i++) await new Promise((next) => setTimeout(next, 50));
  assert.ok(ready(), "기다려도 끝나지 않았다");
}
