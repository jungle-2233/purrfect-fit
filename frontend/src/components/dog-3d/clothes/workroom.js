// 옷을 만드는 방. 화면과 따로 도는 일꾼(workroom.worker.js)에서 돌아서, 만드는 동안에도 강아지가 느려지지 않는다.
// 화면 쪽에서 부탁하고 만든 옷을 모아 두는 일은 tailor.js가 한다.
import { fitPos } from "../animated/fit.js";
import { Motion } from "../animated/motion.js";
import { makeBody } from "./body.js";
import { makeDress } from "./dress.js";
import { fitFur } from "./hair.js";
import { hashOf } from "./hash.js";
import { firstHairs } from "./marks.js";
import { wrap } from "./parcel.js";
import { createLine } from "./turns.js";

const CHUNK = 8000; // 한 번에 보는 털 수
const SOON = 40000; // 강아지가 처음 뜰 때 그리는 털 수(animated/quality.js). 여기까지 보면 먼저 보내서 바로 입게 한다

/**
 * @param send 만든 것을 보내는 함수. { id, dress, marks, isMore 나머지 털을 이어서 보낼지 }, { id }(shelf에만 두었을 때) 또는 { id, error }
 * @param busy 쉬지 않고 이어서 하는 시간(ms). 사이마다 새 부탁을 받는다(turns.js)
 * @param shelf 만든 옷을 두고 꺼내는 곳(shelf.js). 없으면 늘 새로 만든다
 * @returns 부탁을 받는 함수. 부탁의 종류는 아래 tasks에 있다
 */
export function createWorkroom(send, busy, shelf = null) {
  const line = createLine(busy);
  const kept = new Map(); // 털을 더 볼 옷. key → { touch, hide, move, press }
  let dog = null; // { meta, reach, skin, fur }
  let poser = null; // 자세를 미리 보는 뼈대(motion.js). 화면의 강아지와 따로 움직인다
  let posture = null; // 품종마다 다른 자세 값 { nod, earGather, mouth }
  let fit = null;
  let style = null; // 사진에서 읽은 { curl 곱슬함, long 털 길이 }
  let body = null; // 지금 치수의 몸. 치수가 바뀌면 다시 만든다
  let keeps = { tables: 1, shelf: 0 }; // kept와 shelf에 둘 옷의 수
  const asked = new Map(); // 처음부터 만들 옷. 부탁 번호 → { name shelf에서 찾을 이름, job }
  const spare = new Set(); // shelf에만 두고 보내지는 않을 부탁의 번호
  let coat = { pts: null, name: "" }; // 마지막으로 이름을 붙인 털
  let laid = null; // 옷 위에 눕힌 털의 모양을 적는 곳. 적은 것은 바로 옮겨 담으므로 옷마다 두지 않는다

  const measured = () => (body ??= makeBody(dog, fit));

  /** 이 강아지의 이름. 처음 받은 털까지만 본다. 나중에 더 심은 털은 옷 모양과 상관없다 */
  function dogName() {
    const { meta, reach, skin, fur } = dog;
    if (coat.pts === fur.pts) return coat.name;
    const first = firstHairs(fur),
      hairs = [fur.root, fur.bone, fur.wgt, fur.nor, fur.pts].map((list) => list.subarray(0, (list.length / fur.n) * first));
    coat = { pts: fur.pts, name: hashOf([JSON.stringify([meta, reach]), skin.pos, skin.nor, skin.bone, skin.wgt, ...hairs]) };
    return coat.name;
  }
  /** 옷 모양을 정하는 것이 모두 같으면 같은 이름. 옷을 만드는 코드가 바뀌어도(version) 달라진다 */
  function shelfName(key) {
    const look = Object.entries(style).filter(([, value]) => value !== null);
    return hashOf([shelf.version, dogName(), JSON.stringify([posture, fit, look, key])]);
  }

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

  /**
   * @param isDressed 화면이 옷 모양은 이미 받았는지, isLast = 나중에 털을 더 볼 일이 없는지
   * @param name shelf에 둘 이름. 두지 않을 옷이면 null
   * @param show 다 되기 전에 입힐 수 있는 데까지를 먼저 보내는 함수
   * @param isSpare () => shelf에만 두고 보내지는 않을지
   */
  function* make({ key, item, size, from, to, isDressed, isLast }, name, show, isSpare) {
    // 계산표에는 옷 모양이 없어서, 화면이 옷을 버렸다가 다시 부탁하면 처음부터 만든다
    let sheet = isDressed ? kept.get(key) : null,
      dress = null;
    if (!sheet) {
      const next = yield* makeDress(measured(), poser, item, size);
      if (!isDressed) dress = wrap(next);
      sheet = { touch: next.touch, hide: new Uint8Array(0), move: new Uint8Array(0), press: new Int8Array(0) };
      from = 0; // 나중에 심은 털은 앞의 털을 따라 하므로 앞에서부터 다시 본다
    }
    const first = firstHairs(dog.fur),
      stops = [...new Set([SOON, first, to])].filter((at) => at > from && at <= to).sort((a, b) => a - b),
      marks = [];
    let shown = 0; // 먼저 보낸 표시의 수
    for (const end of stops) {
      marks.push(yield* look(sheet, from, end));
      from = end;
      if (dress && end === SOON && end < to && !isSpare()) {
        show({ dress, marks: [...marks], isMore: true });
        shown = marks.length;
      }
      // 만드는 사이에 털을 잘랐으면(이름이 달라진다) 두지 않는다
      if (name && end === first && name === shelfName(key)) shelf.put(name, { dress, marks: [...marks] }, keeps.shelf);
    }
    if (isSpare()) return {};
    kept.delete(key);
    if (!isLast) kept.set(key, sheet);
    if (kept.size > keeps.tables) kept.delete(kept.keys().next().value);
    return { dress: shown ? null : dress, marks: marks.slice(shown) };
  }

  /** shelf에 있으면 만들지 않고(만들던 중이면 그만두고) 그것을 보낸다. shelf에만 둘 옷이면 있다고만 알린다 */
  async function bring(id, name) {
    const isSpare = spare.has(id),
      found = isSpare ? await shelf.has(name) : await shelf.take(name);
    if (isSpare !== spare.has(id)) return bring(id, name); // 찾아보는 사이에 화면에서도 쓰기로 했다
    if (!found || !asked.delete(id)) return; // 없거나, 그사이 입힐 만큼 만들었거나 그만둔 옷
    line.drop((other) => other !== id);
    send(isSpare ? { id } : { id, ...found });
  }
  shelf?.onPut((name) => {
    for (const [id, one] of asked) if (one.name === name) bring(id, name);
  });

  const tasks = {
    /** 강아지를 받는다. pose = { nod, earGather, mouth } 품종마다 다른 자세 값(dog.js), keeps = { tables 계산 도중의 표까지 둘 옷의 수, shelf 브라우저에 둘 옷의 수 } */
    dog({ dog: next, pose, keeps: room }) {
      dog = { ...next, fur: { ...next.fur } };
      [posture, keeps] = [pose, room];
      poser = new Motion(dog.meta.bones);
      Object.assign(poser, { nod: pose.nod, earGather: pose.earGather });
    },
    /** 털을 더 심었거나(앞부분은 같고 뒤에 이어 붙는다) 잘랐다(바로 뒤에 fit이 온다) */
    fur({ fur }) {
      Object.assign(dog.fur, fur); // 만들던 옷도 같은 털 자료를 보고 있다
    },
    /** 치수나 털 모양이 바뀌었다. 하던 일은 모두 그만둔다. isSoon = 곧 옷을 부탁할 것이라 몸을 먼저 재 둘지 */
    fit({ fit: next, style: look, isSoon = !shelf }) {
      line.drop();
      asked.clear();
      kept.clear();
      [fit, style, body] = [next, look, null];
      const at = (p) => fitPos(fit, p),
        bones = dog.meta.bones.map((b) => ({ ...b, at: at(b.at) }));
      poser.resize(bones, fit.scale, fit.legs, at(posture.mouth));
      if (isSoon) line.add({ id: 0, rank: 1, run: soon(measured), done() {} });
    },
    make({ id, rank, isSpare, ...order }) {
      if (isSpare) spare.add(id);
      const name = shelf && !order.from && !order.isDressed ? shelfName(order.key) : null,
        answer = (made) => {
          asked.delete(id);
          send({ id, ...made });
        },
        done = (made, error) => answer(error ? { error: String(error) } : made),
        job = { id, rank, run: make(order, name, answer, () => spare.has(id)), done };
      if (!name) return line.add(job);
      asked.set(id, { name, job });
      bring(id, name).then(() => asked.has(id) && line.add(job));
    },
    /** isWanted = shelf에만 두려던 옷을 화면에도 보내 달라고 하는지 */
    hurry({ id, rank, isWanted }) {
      if (isWanted) spare.delete(id);
      if (asked.has(id)) asked.get(id).job.rank = rank; // 아직 shelf를 찾아보는 중일 수 있다
      line.hurry(id, rank);
    },
    /** 다른 일꾼이 지금 입으려는 옷을 만드는 동안 쉬어서, 그 일이 느려지지 않게 한다 */
    rest({ on }) {
      line.rest(on);
    },
    drop({ ids }) {
      line.drop((id) => !ids.includes(id));
      for (const id of ids) asked.delete(id);
    },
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
