// 옷 만들기를 일꾼(workroom.js)에게 부탁하고, 만든 옷을 모아 두었다가 다시 입을 때 그대로 꺼내 준다.
import { unwrap } from "./parcel.js";
import { createWorkroom } from "./workroom.js";

const NOW = 0; // 지금 입으려고 기다리는 옷
const WORN = 1; // 입고 있는 옷의 나머지 털
const LATER = 2; // 미리 만들어 두는 옷. 먼저 만들 것부터 1씩 커진다
const PIECE = 70000; // 한 번에 부탁하는 털 수. 처음 받은 털이 이만큼이고, 여기까지 보면 입힐 수 있다
const BUSY = 8; // 일꾼을 못 쓸 때 화면을 멈추지 않고 이어서 계산하는 시간(ms)

/** 휴대폰과 태블릿은 메모리가 적어서 옷을 적게 모아 둔다. most = 모아 둘 옷, keeps = 일꾼이 계산 도중의 표까지 남겨 둘 옷 */
const roomFor = (isTouch) => (isTouch ? { most: 5, keeps: 1 } : { most: 12, keeps: 4 });
const ENOUGH = 4; // CPU 코어가 이보다 적은 기기에서는 미리 만들면 강아지의 움직임이 느려질 수 있다

/** 옷 모양과 상관없는 값. 무늬 그림과 안쪽 색만 다른 색상은 같은 옷 모양을 함께 쓴다 */
const NOT_SHAPE = ["productId", "name", "color", "sourceUrl", "points", "status", "textureUrl", "lining"];

/** 옷 모양을 정하는 값만 모은 이름 */
const nameOf = (item, size) =>
  JSON.stringify([size, Object.entries(item).filter(([key]) => !NOT_SHAPE.includes(key))]);

/**
 * @param dog { meta, reach, skin, fur } 강아지 파일에서 읽은 값
 * @param pose { nod, earGather, mouth } 품종마다 다른 자세 값
 * @param onMarks (표시) 입고 있는 옷에서 더 본 털의 표시가 왔을 때
 */
export function createTailor({ dog, pose, onMarks, isTouch = window.matchMedia("(pointer: coarse)").matches }) {
  const { most, keeps } = roomFor(isTouch);
  const made = new Map(); // 이름 → 옷 { key, item, size, dress, sheets, marked 표시를 본 털 수, job 부탁한 일, turn 미리 만들 차례 }. 오래 안 쓴 것이 앞에 온다
  const jobs = new Map(); // 부탁한 일 번호 → { id, rank, one }
  let waiting = []; // 옷이 되기를 기다리는 곳들
  let count = 0;
  let sent = dog.fur.n; // 일꾼에게 보낸 털 수
  let shape = null; // { fit, style }
  let worn = null;
  let room = openWorker() ?? openHere();

  function openWorker() {
    try {
      const worker = new Worker(new URL("./workroom.worker.js", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }) => receive(data);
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
  /** 일꾼이 멈추면 화면 쪽에서 이어서 만든다 */
  function retreat() {
    if (!room.isApart) return;
    room.close();
    room = openHere();
    greet();
    const left = [...jobs.values()];
    jobs.clear();
    for (const { one, rank } of left) {
      one.job = null;
      if (rank < LATER) ask(one, rank);
    }
  }
  function greet() {
    sent = dog.fur.n;
    room.send({ type: "dog", dog, pose, keeps });
    if (shape) room.send({ type: "fit", ...shape });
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
  const rankOf = (one) => (one === worn ? WORN : LATER + one.turn + (one.dress ? most : 0));

  function hurry(job, rank) {
    if (job.rank === rank) return;
    job.rank = rank;
    room.send({ type: "hurry", id: job.id, rank });
  }

  /** 옷이나 아직 안 본 털의 표시를 부탁한다. need = 지금 꼭 봐야 하는 털 수 */
  function ask(one, rank, need = 0) {
    if (one.job) return hurry(one.job, rank);
    const { key, item, size, marked: from } = one,
      to = Math.min(dog.fur.n, need > from ? need : from + PIECE),
      job = { id: ++count, rank, one };
    one.job = job;
    jobs.set(job.id, job);
    const isLast = to >= dog.meta.full; // 털은 이 수까지만 늘어난다
    room.send({ type: "make", id: job.id, rank, key, item, size, from, to, isDressed: !!one.dress, isLast });
  }

  function receive({ id, dress, marks, error }) {
    const job = jobs.get(id);
    if (!job) return; // 그만둔 일
    const { one } = job;
    jobs.delete(id);
    one.job = null;
    if (error) {
      made.delete(one.key);
      one.error = new Error(error);
    } else {
      one.dress ??= unwrap(dress);
      if (!marks.from) one.sheets = [];
      one.sheets.push(marks);
      one.marked = marks.to;
      if (one === worn) onMarks(marks);
      goOn(one);
    }
    wake();
  }

  /** 아직 안 본 털이 있으면 쉬는 동안 이어서 본다 */
  function goOn(one) {
    if (one.marked < dog.fur.n && (one === worn || room.isApart)) ask(one, rankOf(one));
  }

  function wake() {
    const all = waiting;
    waiting = [];
    for (const go of all) go();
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
     * @param list [{ item, size }]. 모아 둘 자리가 모자라면 뒤에 있는 것은 뺀다
     * @returns 미리 만들기로 한 것들
     */
    plan(list) {
      const canPlan = room.isApart && navigator.hardwareConcurrency >= ENOUGH, // 화면 쪽에서 만들면 강아지가 느려진다
        names = list.map(({ item, size }) => nameOf(item, size)),
        taken = canPlan ? [...new Set(names)].slice(0, most - 2) : [],
        wanted = taken.map((name) => list[names.indexOf(name)]).map(({ item, size }) => find(item, size)),
        stale = [...jobs.values()].filter(({ one, rank }) => rank >= LATER && !one.dress && !wanted.includes(one));
      for (const { id, one } of stale) {
        jobs.delete(id);
        one.job = null;
        made.delete(one.key);
      }
      if (stale.length) room.send({ type: "drop", ids: stale.map(({ id }) => id) });
      for (const one of made.values()) one.turn = wanted.includes(one) ? wanted.indexOf(one) : most;
      for (const { rank, one } of jobs.values()) if (rank >= LATER) hurry(one.job, rankOf(one));
      for (const one of wanted) if (one.marked < dog.fur.n && !one.job) ask(one, rankOf(one));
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
      if (JSON.stringify(next) === JSON.stringify(shape)) return false;
      shape = next;
      made.clear();
      jobs.clear();
      worn = null;
      room.send({ type: "fit", ...shape });
      wake();
      return true;
    },
    /** 털을 더 심었을 때 */
    refur() {
      if (dog.fur.n === sent) return;
      sent = dog.fur.n;
      room.send({ type: "fur", fur: dog.fur });
      for (const one of made.values()) if (one.dress) goOn(one);
    },
    close() {
      room.close();
      made.clear();
      jobs.clear();
      wake();
    },
  };
}
