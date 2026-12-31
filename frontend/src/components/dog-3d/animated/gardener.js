// 털을 심는 일꾼(grow.worker.js)을 부른다. 심는 동안에도 강아지와 화면이 느려지지 않는다.
import { growTo } from "./grow.js";

let worker = null;
let turn = 0;
const waiting = new Map(); // 맡긴 일의 번호마다 { done, fail }

function hire() {
  worker = new Worker(new URL("./grow.worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data: { id, grown } }) => {
    waiting.get(id)?.done(grown);
    waiting.delete(id);
    if (!waiting.size) letGo(); // 다 심으면 일꾼이 쓰던 메모리를 비운다
  };
  worker.onerror = () => {
    for (const { fail } of waiting.values()) fail();
    waiting.clear();
    letGo();
  };
}
function letGo() {
  worker?.terminate();
  worker = null;
}

/** 맡긴다. 일꾼을 못 쓰는 브라우저이거나 일꾼이 멈추면 오류를 낸다 */
const ask = (whole, upTo, { skin, meta, reach, eye }) =>
  new Promise((done, fail) => {
    if (!worker) hire();
    const id = ++turn;
    waiting.set(id, { done, fail });
    const { strands, full, lo, size, K } = meta;
    worker.postMessage({ id, whole, upTo, dog: { skin, meta: { strands, full, lo, size, K }, reach, eye } });
  });

/**
 * 털을 upTo올까지 늘린 자료를 돌려준다. 받는 값과 돌려주는 값은 grow.js의 growTo와 같다.
 */
export async function plant(whole, upTo, dog, signal) {
  const grown = await ask(whole, upTo, dog).catch(() => null);
  signal?.throwIfAborted();
  return grown ?? growTo(whole, upTo, dog, signal);
}
