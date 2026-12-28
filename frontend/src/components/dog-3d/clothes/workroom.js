// 옷을 만드는 방. 화면과 따로 도는 일꾼(workroom.worker.js)에서 돌아서, 만드는 동안에도 강아지가 느려지지 않는다.
// 화면 쪽에서 부탁하고 만든 옷을 모아 두는 일은 tailor.js가 한다.
import { fitPos } from "../animated/fit.js";
import { Motion } from "../animated/motion.js";
import { makeBody } from "./body.js";
import { makeDress } from "./dress.js";
import { fitFur } from "./hair.js";
import { wrap } from "./parcel.js";
import { createLine } from "./turns.js";

const CHUNK = 8000; // 한 번에 보는 털 수

/**
 * @param send 만든 것을 보내는 함수. { id, dress, marks } 또는 { id, error }
 * @param busy 쉬지 않고 이어서 하는 시간(ms). 사이마다 새 부탁을 받는다(turns.js)
 * @returns 부탁을 받는 함수. 부탁의 종류는 아래 tasks에 있다
 */
export function createWorkroom(send, busy) {
  const line = createLine(busy);
  const kept = new Map(); // 털을 더 볼 옷. key → { touch, hide, move, press }
  let dog = null; // { meta, reach, skin, fur }
  let poser = null; // 자세를 미리 보는 뼈대(motion.js). 화면의 강아지와 따로 움직인다
  let mouth = null;
  let fit = null;
  let style = null; // 사진에서 읽은 { curl 곱슬함, long 털 길이 }
  let body = null; // 지금 치수의 몸. 치수가 바뀌면 다시 만든다
  let most = 1; // kept에 둘 옷의 수
  let laid = null; // 옷 위에 눕힌 털의 모양을 적는 곳. 적은 것은 바로 옮겨 담으므로 옷마다 두지 않는다

  const measured = () => (body ??= makeBody(dog, fit));

  /** 표시를 적는 목록을 지금 털 수에 맞춘다. 앞부분은 그대로다 */
  function grown(sheet) {
    const n = dog.fur.n;
    if (sheet.press.length === n) return;
    const longer = (list, size) => {
      const next = new list.constructor(n * size);
      next.set(list);
      return next;
    };
    sheet.hide = longer(sheet.hide, 4);
    sheet.move = longer(sheet.move, 4);
    sheet.press = longer(sheet.press, 1);
  }

  /** from번째부터 to번째 앞까지의 털이 옷에 닿는지 본다 */
  function* look(sheet, from, to) {
    const K = dog.meta.K,
      shapes = [];
    for (let at = from; at < to; at += CHUNK) {
      const end = Math.min(to, at + CHUNK),
        { body: on, grid, cover, moved } = sheet.touch;
      grown(sheet);
      if (laid?.length !== dog.fur.n * K) laid = new Uint32Array(dog.fur.n * K);
      const { hide, move, press } = sheet;
      fitFur(on, grid, cover, dog.fur, laid, { mark: moved, out: move }, style, hide, press, at, end);
      for (let i = at; i < end; i++) if (hide[i * 4 + 1]) shapes.push(laid.slice(i * K, i * K + K));
      yield;
    }
    return {
      from,
      to,
      hide: sheet.hide.slice(from * 4, to * 4),
      move: sheet.move.slice(from * 4, to * 4),
      press: sheet.press.slice(from, to),
      shapes: joined(shapes, K), // 모양이 바뀐 털(hide의 둘째 값이 있는 털)의 모양을 차례로
    };
  }

  /** @param isDressed 화면이 옷 모양은 이미 받았는지, isLast = 나중에 털을 더 볼 일이 없는지 */
  function* make({ key, item, size, from, to, isDressed, isLast }) {
    let sheet = kept.get(key),
      dress = null;
    if (!sheet) {
      const next = yield* makeDress(measured(), poser, item, size);
      if (!isDressed) dress = wrap(next);
      sheet = { touch: next.touch, hide: new Uint8Array(0), move: new Uint8Array(0), press: new Int8Array(0) };
      from = 0; // 나중에 심은 털은 앞의 털을 따라 하므로 앞에서부터 다시 본다
    }
    const marks = yield* look(sheet, from, to);
    kept.delete(key);
    if (!isLast) kept.set(key, sheet);
    if (kept.size > most) kept.delete(kept.keys().next().value);
    return { dress, marks };
  }

  const tasks = {
    /** 강아지를 받는다. pose = { nod, earGather, mouth } 품종마다 다른 자세 값(dog.js), keeps = kept에 둘 옷의 수 */
    dog({ dog: next, pose, keeps }) {
      dog = { ...next, fur: { ...next.fur } };
      most = keeps;
      mouth = pose.mouth;
      poser = new Motion(dog.meta.bones);
      Object.assign(poser, { nod: pose.nod, earGather: pose.earGather });
    },
    /** 털을 더 심었다. 앞부분은 같고 뒤에 이어 붙는다 */
    fur({ fur }) {
      Object.assign(dog.fur, fur); // 만들던 옷도 같은 털 자료를 보고 있다
    },
    /** 치수나 털 모양이 바뀌었다. 하던 일은 모두 그만둔다 */
    fit({ fit: next, style: look }) {
      line.drop();
      kept.clear();
      [fit, style, body] = [next, look, null];
      const at = (p) => fitPos(fit, p),
        bones = dog.meta.bones.map((b) => ({ ...b, at: at(b.at) }));
      poser.resize(bones, fit.scale, fit.legs, at(mouth));
      line.add({ id: 0, rank: 1, run: soon(measured), done() {} });
    },
    make({ id, rank, ...order }) {
      const done = (made, error) => send(error ? { id, error: String(error) } : { id, ...made });
      line.add({ id, rank, run: make(order), done });
    },
    hurry: ({ id, rank }) => line.hurry(id, rank),
    drop: ({ ids }) => line.drop((id) => !ids.includes(id)),
  };
  return ({ type, ...order }) => tasks[type](order);
}

function* soon(job) {
  job();
}

function joined(lists, size) {
  const all = new Uint32Array(lists.length * size);
  lists.forEach((list, n) => all.set(list, n * size));
  return all;
}
