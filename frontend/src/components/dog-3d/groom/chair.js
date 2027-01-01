// 미용 의자 하나. 털의 한 토막을 맡아 자른다. 일꾼(barber.worker.js)에서 돌고, 일꾼을 못 쓰는 브라우저에서는 화면 쪽에서 돈다.
import { earPose, earsOf, readBody } from "./body.js";
import { sit, trim } from "./cut.js";
import { readSkin } from "./skin.js";

const CHUNK = 6000; // 이만큼 자르고 새 부탁이 왔는지 본다

/**
 * @param send (결과, 넘겨줄 배열들) => void
 * @param rest () => Promise. 새 부탁을 받을 틈을 준다
 */
export function openChair(send, rest) {
  let seat = null, skin = null, turn = 0, faces = [], ready = Promise.resolve();

  async function seatDog({ meta, reach, fit, arrays, hair, first, coat, isLead }) {
    const body = readBody({ meta, a: arrays }, fit), dog = { meta, reach, scale: fit.scale, body, coat }, next = sit(dog, hair, first);
    for (const step of [next.measure, next.finish]) for (let i = 0; i < next.n; i += CHUNK) { step(i, Math.min(next.n, i + CHUNK)); if (i % (CHUNK * 4) === 0) await rest(); }
    skin = isLead ? readSkin({ pos: arrays.sPos, col: arrays.sCol, wgt: arrays.sWgt }, hair, meta) : null;
    seat = next;
  }
  async function cut(id, look) {
    await ready;
    if (id !== turn) return;
    const job = trim(seat, look), { root, col, pts, nor, left } = job.result;
    for (let i = 0; i < seat.n; i += CHUNK) {
      job.work(i, Math.min(seat.n, i + CHUNK));
      await rest();
      if (id !== turn) return; // 그사이 다른 컷을 골랐다
    }
    const bare = skin?.(left);
    send({ id, first: seat.first, root, col, pts, nor, skin: bare, ears: earPose(seat.dog.body, earsOf(seat.dog.body, seat.dog.coat, look)), wanting: job.wanting }, [root, col, pts, nor, ...(bare ? [bare.wgt] : [])].map((list) => list.buffer));
    warm();
  }
  /** 곧 고를 얼굴 모양을 쉬는 동안 미리 만들어 둔다. 자를 부탁이 오면 멈추고, 다 자르면 이어서 만든다 */
  async function warm() {
    await ready;
    const mine = seat, asked = turn;
    for (const face of faces) {
      await rest();
      if (turn !== asked || seat !== mine) return;
      mine.headOf(face);
    }
  }
  return ({ type, ...order }) => {
    if (type === "warm") { faces = order.faces; warm(); }
    else if (type === "sit") { turn = 0; ready = seatDog(order); ready.then(() => send({ seated: true, first: order.first })); }
    else { turn = order.id; cut(order.id, order.look); }
  };
}
