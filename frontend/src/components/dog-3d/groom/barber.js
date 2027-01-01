// 미용사. 털을 일꾼 몇 명에게 나눠 맡겨 자르고, 다 자르면 한 벌로 모아 준다.
import { openChair } from "./chair.js";

const MOST = 4; // 일꾼의 수. 컴퓨터의 코어 하나는 화면 몫으로 남긴다
const NEEDED = ["sPos", "sBone", "sWgt", "sCol"];

function hire(receive, onError) {
  const worker = new Worker(new URL("./barber.worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => receive(data);
  worker.onerror = onError;
  return { send: (order, lists) => worker.postMessage(order, lists), close: () => worker.terminate() };
}
/** 일꾼을 못 쓰는 브라우저에서는 화면 쪽에서 조금씩 나눠 자른다 */
const here = (receive) => ({ send: openChair(receive, () => new Promise((next) => { setTimeout(next); })), close() {} });

/**
 * @param dog { meta, reach, arrays: dog.bin의 배열과 눈·코의 처음 자리(EyeP, NoseP) }
 */
export function createBarber({ meta, reach, arrays }) {
  const count = Math.max(1, Math.min(MOST, (navigator.hardwareConcurrency || 2) - 1));
  let crew = null, turn = 0, job = null, total = 0, seated = null;

  function receive(made) {
    if (made.seated || !job || made.id !== job.id) return;
    job.parts.push(made);
    if (job.parts.length < crew.length) return;
    const { parts, done } = job;
    job = null;
    const join = (key, size) => {
      const all = new parts[0][key].constructor(total * size);
      for (const part of parts) all.set(part[key], part.first * size);
      return all;
    };
    done({ root: join("root", 4), col: join("col", 4), pts: join("pts", meta.K), nor: join("nor", 4), skin: parts.find((part) => part.skin).skin, ears: parts[0].ears, short: parts.reduce((sum, part) => sum + part.wanting, 0) / total });
  }

  function open() {
    try {
      return Array.from({ length: count }, () => hire(receive, retreat));
    } catch {
      return [here(receive)];
    }
  }
  /** 일꾼이 하나라도 멈추면 모두 보내고, 화면 쪽에서 처음부터 다시 자른다 */
  function retreat() {
    if (!crew || crew.isHere) return;
    for (const { close } of crew) close();
    crew = Object.assign([here(receive)], { isHere: true });
    seat(...seated);
    if (job) ask(job.look, job.done);
  }

  function ask(look, done) {
    job = { id: ++turn, look, parts: [], done };
    for (const { send } of crew) send({ type: "cut", id: turn, look });
  }
  const stop = () => {
    job?.done(null);
    job = null;
  };

  /** 자르지 않은 털을 맡긴다. 털이 늘거나 치수가 바뀌면 다시 부른다 */
  function seat(hair, fit, coat) {
    seated = [hair, fit, coat];
    crew ??= open();
    total = hair.n;
    const each = Math.ceil(total / crew.length), bones = meta.bones.map(({ name, at }) => ({ name, at }));
    crew.forEach(({ send }, i) => {
      const from = i * each, to = Math.min(total, from + each);
      const own = Object.fromEntries(Object.entries({ root: 4, col: 4, pts: meta.K, nor: 4, bone: 4, wgt: 4 }).map(([key, size]) => [key, hair[key].slice(from * size, to * size)]));
      const body = { ...Object.fromEntries(NEEDED.map((key) => [key, arrays[key]])), EyeP: arrays.EyeP, NoseP: arrays.NoseP };
      send({ type: "sit", meta: { K: meta.K, lo: meta.lo, size: meta.size, bones }, reach, fit, coat, arrays: body, hair: own, first: from, isLead: i === 0 }, Object.values(own).map((list) => list.buffer));
    });
  }

  return {
    seat,
    /** 곧 고를 얼굴 모양(cuts.js의 FACES)들을 미리 만들어 둔다. 앉힌 다음에 부른다 */
    warm(faces) { for (const { send } of crew) send({ type: "warm", faces }); },
    /** @returns 자른 털과 살, 귀의 자세. 그사이 다른 컷을 부탁하거나 그만두면 null */
    cut: (look) => new Promise((done) => {
      stop();
      ask(look, done);
    }),
    /** 부탁해 둔 컷을 그만둔다 */
    stop,
    close() {
      stop();
      for (const { close } of crew ?? []) close();
      crew = null;
    },
  };
}
