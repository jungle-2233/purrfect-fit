// 옷 만들기를 일꾼(workroom.js)에게 부탁하고, 만든 옷을 모아 두었다가 다시 입을 때 그대로 꺼내 준다.
import { hireWorker } from "./hire.js";
import { firstOf, startsWith } from "./marks.js";
import { nameOf } from "./order.js";
import { unwrap } from "./parcel.js";
import { helpersFor, roomFor } from "./room.js";
import { callOnDemand } from "./visit.js";
import { createWorkroom } from "./workroom.js";

const NOW = 0; // 지금 입으려고 기다리는 옷
const WORN = 1; // 입고 있는 옷의 나머지 털
const LATER = 2; // 미리 만들어 두는 옷. 먼저 만들 것부터 1씩 커진다
const PIECE = 70000; // 한 번에 부탁하는 털 수. 처음 받은 털이 이만큼이다
const BUSY = 8; // 일꾼을 못 쓸 때 화면을 멈추지 않고 이어서 계산하는 시간(ms)
const IDLE = 20000; // 할 일이 없는 채로 이만큼(ms) 지나면 나눠 맡던 일꾼들을 보내 메모리를 돌려준다
const ENOUGH = 4; // CPU 코어가 이보다 적은 기기에서는 미리 만들면 강아지의 움직임이 느려질 수 있다

/**
 * @param dog { meta, reach, skin, fur } 강아지 파일에서 읽은 값
 * @param pose { nod, earGather, mouth } 품종마다 다른 자세 값
 * @param onMarks (표시) 입고 있는 옷에서 더 본 털의 표시가 왔을 때
 * @param helperCount 여러 벌을 함께 만들 일꾼의 수
 * @param spareCount 화면은 들고 있지 않고 브라우저에만(shelf.js) 미리 만들어 둘 옷의 수. 개발 서버에서는 옷을 두지 않아 만들지 않는다
 * @param isGuest 옷을 안 입을 수도 있는 친구 강아지인지. 일꾼을 옷 만들 때만 부르고(visit.js), 나중에 더 심은 털은 옆의 털을 따라 둔다(marks.js)
 */
export function createTailor({
  dog,
  pose,
  onMarks,
  isGuest = false,
  isTouch = window.matchMedia("(pointer: coarse)").matches,
  helperCount = isGuest ? 0 : helpersFor(isTouch),
  spareCount = helperCount && process.env.NODE_ENV === "production" ? roomFor(isTouch).spare : 0,
}) {
  const { most, keeps } = roomFor(isTouch);
  const firstCome = dog.fur.n; // 처음 받은 털 수. 일을 나눠 맡은 일꾼은 이 털만 갖고 있다
  const hairs = () => (isGuest ? firstCome : dog.fur.n); // 옷에 닿는지 볼 털 수
  const made = new Map(); // 이름 → 옷 { key, item, size, dress, sheets, marked 표시를 본 털 수, job 부탁한 일, turn 미리 만들 차례 }. 오래 안 쓴 것이 앞에 온다
  let spares = new Map(); // 이름 → 브라우저에만 둘 옷 { key, item, size, marked, job, turn, isSpare }. 먼저 만들 것이 앞에 온다
  const stocked = new Set(); // 브라우저에 두었다고 답을 받은 옷의 이름
  const jobs = new Map(); // 부탁한 일 번호 → { id, rank, one }
  const waiting = []; // 옷이 되기를 기다리는 곳들
  let count = 0;
  let sent = dog.fur; // 일꾼에게 보낸 털 { n, pts }
  let shape = null; // { fit, style }
  let worn = null;
  let aimed = null; // 마우스를 올린 옷
  let room = (isGuest ? callOnDemand(openWorker, receive, retreat) : openWorker()) ?? openHere();
  // 여러 벌을 미리 만들 때 일을 나눠 맡는 일꾼들. 처음 받은 털까지만 본다. 뒤에 심은 털은 room이 본다
  let helpers = room.isApart ? Array.from({ length: helperCount }, () => openWorker()).filter(Boolean) : [];
  let leaving = 0; // helpers를 보낼 알람

  function openWorker(take = receive) {
    try {
      const worker = hireWorker();
      worker.onmessage = ({ data }) => take(data);
      worker.onerror = retreat;
      return { send: (order) => worker.postMessage(order), close: () => worker.terminate(), isApart: true };
    } catch {
      return null; // 일꾼을 못 쓰는 브라우저
    }
  }
  function openHere() {
    const send = createWorkroom((answer) => queueMicrotask(() => receive(answer)), BUSY);
    return { send, close: () => send({ type: "drop", ids: [...jobs.keys()] }), isApart: false };
  }
  /** 일꾼이 하나라도 멈추면 모두 보내고 화면 쪽에서 이어서 만든다 */
  function retreat() {
    if (!room.isApart) return;
    for (const { close } of [room, ...helpers]) close();
    [room, helpers] = [openHere(), []];
    greet();
    const left = [...jobs.values()];
    for (const all of [jobs, spares]) all.clear();
    for (const { one, rank } of left) {
      one.job = null;
      if (rank < LATER) ask(one, rank);
    }
  }
  function greet() {
    sent = { ...dog.fur };
    room.send({ type: "dog", dog, pose, keeps });
    for (const { send } of helpers) send({ type: "dog", dog, pose, keeps: { ...keeps, tables: 0 } });
    if (shape) room.send({ type: "fit", ...shape, isSoon: true });
  }
  /** 맡은 일이 가장 적은 일꾼. 브라우저에만 둘 옷은 급하지 않아서 세지 않는다 */
  function freest() {
    const load = new Map([room, ...helpers].map((one) => [one, 0]));
    for (const job of jobs.values()) if (!job.one.isSpare) load.set(job.room, load.get(job.room) + 1);
    return [...load].reduce((least, one) => (one[1] < least[1] ? one : least))[0];
  }

  /** 지금 입으려거나 곧 누를 옷을 만드는 동안 다른 일꾼은 쉬게 한다. 여럿이 함께 일하면 저마다 조금씩 느려진다 */
  function focus() {
    const all = [...jobs.values()],
      urgent = all.find(({ rank }) => rank === NOW) ?? all.find(({ one }) => one === aimed && !one.dress);
    for (const one of [room, ...helpers]) {
      const on = Boolean(urgent) && urgent.room !== one;
      if (on === Boolean(one.isResting)) continue;
      one.isResting = on;
      one.send({ type: "rest", on });
    }
  }

  function dismiss() {
    if (jobs.size) return;
    for (const { close } of helpers.splice(0)) close();
  }

  /** 이 옷의 자리. 없으면 만들고, 자리가 모자라면 오래 안 쓴 옷부터 버린다 */
  function find(item, size) {
    const key = nameOf(item, size),
      one = made.get(key) ?? { key, item, size, dress: null, sheets: [], marked: 0, job: null, turn: most };
    made.delete(key);
    made.set(key, one);
    for (const old of [...made.values()].slice(0, Math.max(0, made.size - most)))
      if (old !== worn && !old.job) made.delete(old.key);
    return one;
  }

  /** 지금 입으려는 옷이 아닐 때의 급한 정도. 미리 만드는 옷끼리는 입힐 수 있게 되는 데까지를 먼저 한다 */
  const rankOf = (one) => (one === worn ? WORN : LATER + one.turn + (one.marked < PIECE ? 0 : most + spareCount));

  function hurry(job, rank) {
    if (job.rank === rank) return;
    job.rank = rank;
    job.room.send({ type: "hurry", id: job.id, rank });
    focus();
  }

  /** 브라우저에만 두려고 만들던 옷을 화면에서도 쓰기로 했다. 하던 일을 그대로 이어서 하고 보내 달라고 한다 */
  function claim(one, rank) {
    const { job } = spares.get(one.key);
    spares.delete(one.key);
    one.job = Object.assign(job, { one, rank });
    job.room.send({ type: "hurry", id: job.id, rank, isWanted: true });
    focus();
  }

  /** 화면이 들고 있을 옷이 다 되면, 일꾼마다 브라우저에만 둘 옷을 한 벌씩 맡긴다 */
  function feed() {
    const all = [...jobs.values()];
    if (all.some(({ one }) => !one.isSpare && one.marked < PIECE)) return;
    for (const at of [room, ...helpers]) {
      const next = [...spares.values()].find(({ job }) => !job);
      if (next && !all.some((job) => job.one.isSpare && job.room === at)) ask(next, rankOf(next), 0, at);
    }
  }

  /** 옷이나 아직 안 본 털의 표시를 부탁한다. need = 지금 꼭 봐야 하는 털 수, at = 맡길 일꾼 */
  function ask(one, rank, need = 0, at = null) {
    if (one.job) return hurry(one.job, rank);
    if (!one.isSpare && spares.get(one.key)?.job) return claim(one, rank);
    if (!one.isSpare) spares.delete(one.key);
    const { key, item, size, isSpare, marked: from } = one,
      to = Math.min(hairs(), from && need > from ? need : Math.max(need, from + PIECE)),
      job = { id: ++count, rank, one, room: at ?? (!from && to <= firstCome ? freest() : room) };
    one.job = job;
    jobs.set(job.id, job);
    clearTimeout(leaving);
    const isLast = to >= dog.meta.full; // 털은 이 수까지만 늘어난다
    job.room.send({ type: "make", id: job.id, rank, key, item, size, from, to, isDressed: !!one.dress, isLast, isSpare });
    focus();
  }

  function receive({ id, dress, marks, isMore, error }) {
    const job = jobs.get(id);
    if (!job) return; // 그만둔 일
    const { one } = job;
    if (!isMore) {
      jobs.delete(id);
      one.job = null;
      if (helpers.length && !jobs.size) leaving = setTimeout(dismiss, IDLE);
    }
    if (error) {
      made.delete(one.key);
      one.error = new Error(error);
    } else if (!marks) {
      stocked.add(one.key); // 보내 주지 않고 브라우저에만 두었다
      if (!one.isSpare) ask(one, job.rank); // 그사이 화면에서도 쓰기로 했으면 꺼내 온다
    } else {
      one.dress ??= unwrap(dress);
      for (const sheet of marks) {
        if (!sheet.from) one.sheets = [];
        one.sheets.push(sheet);
        one.marked = sheet.to;
        if (one === worn) onMarks(sheet);
      }
      if (!isMore) goOn(one);
    }
    if (one.isSpare) spares.delete(one.key);
    feed();
    focus();
    wake();
  }

  /** 아직 안 본 털이 있으면 쉬는 동안 이어서 본다 */
  function goOn(one) {
    if (one.marked < hairs() && (one === worn || room.isApart)) ask(one, rankOf(one));
  }

  /** 만들어 둔 옷을 모두 버리고, 바뀐 강아지로 다시 만들 준비를 한다 */
  function startOver(next = shape) {
    shape = next;
    for (const all of [made, jobs, spares, stocked]) all.clear();
    worn = null;
    if (shape) for (const { send } of [room, ...helpers]) send({ type: "fit", ...shape, isSoon: true });
    wake();
    return true;
  }

  function wake() {
    for (const go of waiting.splice(0)) go();
  }

  /** 입으려다 만 옷은 급하지 않게 두고, 기다리던 곳에 알린다 */
  function calm() {
    for (const job of jobs.values()) if (job.rank === NOW) hurry(job, rankOf(job.one));
    wake();
  }

  greet();
  return {
    /**
     * 옷을 만들어 준다. 만들어 둔 옷이면 바로 준다.
     * @param strands () => 꼭 봐야 하는 털 수. 이만큼은 옷에 닿는지 다 본 옷을 준다
     * @param alive () => 아직 이 옷을 입으려는지. 아니면 그만두고 null을 준다
     */
    async make(item, size, strands, alive) {
      calm(); // 앞에 고른 옷은 이제 입지 않는다
      while (alive()) {
        const one = find(item, size); // 기다리는 동안 치수가 바뀌면 새로 만든다
        if (one.dress && one.marked >= strands()) return one;
        ask(one, NOW, strands());
        await new Promise((go) => waiting.push(go));
        if (one.error) throw one.error;
      }
      return null;
    },
    /**
     * 곧 입을 것 같은 옷들을 쉬는 동안 미리 만든다. 앞에 있는 것부터 만든다.
     * @param list [{ item, size, outfit }]. 모아 둘 자리가 모자라면 뒤에 있는 것은 뺀다. outfit.isAimed = 마우스를 올린 옷, outfit.isSpare = 브라우저에만 두면 되는 옷
     * @returns 미리 만들어 화면이 들고 있기로 한 것들. 강아지의 치수를 아직 모르면 없다
     */
    plan(list) {
      const canPlan = shape && room.isApart && navigator.hardwareConcurrency >= ENOUGH, // 화면 쪽에서 만들면 강아지가 느려진다
        names = list.map(({ item, size }) => nameOf(item, size)),
        at = (name) => list[names.indexOf(name)],
        isExtra = (name) => spareCount > 0 && Boolean(at(name).outfit?.isSpare),
        all = canPlan ? [...new Set(names)] : [],
        taken = all.filter((name) => !isExtra(name)).slice(0, most - 2),
        extra = all.filter(isExtra).slice(0, spareCount),
        order = [...taken, ...extra],
        wanted = taken.map(at).map(({ item, size }) => find(item, size)),
        stale = [...jobs.values()].filter(({ one, rank }) => rank >= LATER && !one.dress && !order.includes(one.key));
      for (const { id, one, room: from } of stale) {
        jobs.delete(id);
        one.job = null;
        if (!one.isSpare) made.delete(one.key);
        from.send({ type: "drop", ids: [id] });
      }
      const missing = extra.filter((name) => !stocked.has(name) && !made.get(name)?.dress),
        spareOf = (name) => spares.get(name) ?? { ...at(name), key: name, marked: 0, job: null, isSpare: true };
      spares = new Map([...spares].filter(([name]) => taken.includes(name)).concat(missing.map((name) => [name, spareOf(name)])));
      aimed = (list[0]?.outfit?.isAimed && wanted[0]) || null;
      for (const one of [...made.values(), ...spares.values()])
        one.turn = order.includes(one.key) ? order.indexOf(one.key) : most + spareCount;
      for (const { rank, one } of jobs.values()) if (rank >= LATER) hurry(one.job, rankOf(one));
      for (const one of wanted) if (one.marked < dog.fur.n && !one.job) ask(one, rankOf(one));
      feed();
      focus();
      return list.filter((_, i) => taken.includes(names[i]));
    },
    /** 입은 옷이 바뀌었을 때. 벗었으면 null */
    wear(one) {
      worn = one;
      calm();
      if (one) goOn(one);
    },
    /** 치수나 털 모양이 바뀌었는지 보고, 바뀌었으면 만들어 둔 옷을 모두 버린다 */
    refit(fit, style) {
      const next = { fit, style };
      return JSON.stringify(next) !== JSON.stringify(shape) && startOver(next);
    },
    /** 털을 더 심었거나, 미용해서 털 모양이 바뀌었을 때. 미용했으면 만들어 둔 옷을 모두 버리고 true를 준다 */
    refur() {
      if (dog.fur.pts === sent.pts) return false;
      const isCut = !startsWith(dog.fur, sent);
      sent = { ...dog.fur };
      for (const one of isCut ? [room, ...helpers] : [room]) one.send({ type: "fur", fur: one === room ? sent : firstOf(sent, firstCome) });
      if (isCut) return startOver();
      for (const one of made.values()) if (one.dress) goOn(one);
      return false;
    },
    /** 여러 일꾼이 함께 일하고 있는지. 이때 화면이 느린 것은 그리는 일이 버거워서가 아닐 수 있다 */
    isCrowded: () => new Set([...jobs.values()].map((job) => job.room)).size > 1,
    close() {
      clearTimeout(leaving);
      for (const { close } of [room, ...helpers]) close();
      for (const all of [made, jobs]) all.clear();
      wake();
    },
  };
}
