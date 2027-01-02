import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVELS } from "./dog.js";
import { keepSmooth } from "./quality.js";

const FULL = LEVELS.length - 1;
const VSYNC = 1000 / 60;

/** 처음에는 7만 올만 있고, loadAll을 부르면 42만 올이 되는 가짜 강아지 */
function makeDog({ loadFails = false } = {}) {
  const dog = {
    level: 0,
    loaded: 70000,
    loads: 0,
    extra: 0,
    path: [0],
    strands: () => Math.min(LEVELS[dog.level].strands, dog.loaded),
    setLevel(level) {
      dog.level = level;
      dog.path.push(level);
    },
    rehearse(strands) {
      dog.extra = Math.max(0, strands - dog.strands());
    },
    async loadAll() {
      dog.loads += 1;
      if (loadFails) throw new Error("끊김");
      dog.loaded = 420000;
    },
  };
  return dog;
}

function control(dog, options = {}) {
  return keepSmooth(() => dog, {
    redraw() {},
    warm: async () => {},
    signal: new AbortController().signal,
    touch: false,
    device: { highest: FULL },
    ...options,
  });
}

/**
 * 1초에 60번 바뀌는 화면에서 seconds초 동안 돌린다.
 * @param cost (강아지, 지난 초) => 한 장면을 그리는 데 걸리는 시간(ms). 화면은 다음 바뀌는 때까지 기다렸다가 바뀐다
 */
async function run(quality, dog, cost, seconds = 60) {
  let work = 0;
  let shown = 0;
  while (shown < seconds * 1000) {
    work = Math.max(work, shown) + cost(dog, shown / 1000);
    const next = Math.max(shown + VSYNC, Math.ceil(work / VSYNC - 1e-6) * VSYNC);
    quality.measure(next - shown, next + 1);
    shown = next;
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
}

/** 올 1만 개를 그리는 시간(ms)이 정해진 기기. 그림자를 켜면 1.5배 걸린다. */
const device = (msPer10k) => (dog) =>
  ((dog.strands() + dog.extra) / 10000) * msPer10k * (LEVELS[dog.level].light ? 1 : 1.5);

test("빠른 기기는 털을 한 단계씩 늘려 끝까지 올라간다", async () => {
  const dog = makeDog();
  await run(control(dog), dog, device(0.2));
  assert.deepEqual(dog.path, LEVELS.map((_, level) => level));
  assert.equal(dog.loads, 1);
});

test("털을 늘리는 동안에는 바쁘다고 하고, 다 늘리면 한가하다고 한다", async () => {
  const dog = makeDog();
  const quality = control(dog);
  await run(quality, dog, () => 4, 1);
  assert.equal(quality.isSettled, false);
  await run(quality, dog, () => 4);
  assert.equal(dog.level, FULL);
  assert.equal(quality.isSettled, true);
});

test("휴대폰도 매끄러우면 털을 더 받아 버티는 데까지 늘린다", async () => {
  const dog = makeDog();
  await run(control(dog, { touch: true }), dog, device(1)); // 약 16만 올까지 버틴다
  assert.equal(dog.strands(), 140000);
});

test("버벅인 단계는 한 번만 더 올려 보고, 그 뒤로는 올라가지 않는다", async () => {
  const dog = makeDog();
  const memory = { highest: FULL };
  await run(control(dog, { device: memory }), dog, device(1), 120);
  assert.equal(dog.path.filter((level) => LEVELS[level].strands === 200000).length, 2);
  assert.equal(LEVELS[memory.highest].strands, 140000);
});

test("옷을 만드느라 버벅인 것은 세지 않아서, 다 만든 뒤에는 털이 끝까지 늘어난다", async () => {
  const dog = makeDog();
  const memory = { highest: FULL };
  let second = 0;
  const cost = (one, now) => device((second = now) < 30 ? 1 : 0.2)(one);
  await run(control(dog, { device: memory, isCrowded: () => second < 30 }), dog, cost, 60);
  assert.equal(dog.level, FULL);
  assert.equal(memory.highest, FULL);
});

test("한 번 알아낸 한계는 다음 강아지가 넘지 않는다", async () => {
  const dog = makeDog();
  await run(control(dog, { device: { highest: 3 } }), dog, device(0.2));
  assert.deepEqual(dog.path, [0, 1, 2, 3]);
});

test("10만 올이 버거운 기기는 나머지 털을 받지 않는다", async () => {
  const dog = makeDog();
  await run(control(dog), dog, device(1.9)); // 약 8만 올까지 버틴다
  assert.equal(dog.strands(), 70000);
  assert.equal(dog.loads, 0);
  assert.equal(dog.extra, 0);
});

test("느린 기기는 가장 가벼운 단계에 머문다", async () => {
  const dog = makeDog();
  await run(control(dog), dog, device(8));
  assert.equal(dog.level, 0);
  assert.equal(dog.loads, 0);
});

test("다 올라간 뒤 기기가 느려지면 털을 줄인다", async () => {
  const dog = makeDog();
  const hot = (d, second) => device(second > 30 ? 0.8 : 0.3)(d);
  await run(control(dog), dog, hot, 29);
  assert.equal(dog.strands(), 420000);
  const warmPhone = makeDog();
  await run(control(warmPhone), warmPhone, hot, 90);
  assert.equal(warmPhone.strands(), 200000);
});

test("다른 일 때문에 한 번 끊긴 것은 털을 줄이는 이유가 되지 않는다", async () => {
  const dog = makeDog();
  let next = 20;
  await run(control(dog), dog, (d, second) => {
    if (second < next) return device(0.2)(d);
    next += 3;
    return 200;
  });
  assert.equal(dog.level, FULL);
  assert.deepEqual(dog.path, LEVELS.map((_, level) => level));
});

test("나머지 털이 없는 강아지는 처음 받은 털로 그림자까지 켠다", async () => {
  const dog = makeDog({ loadFails: true });
  const memory = { highest: FULL };
  await run(control(dog, { device: memory }), dog, device(0.2));
  assert.deepEqual(dog.path, [0, 1, FULL - 1, FULL]);
  assert.equal(dog.loads, 1);
  assert.equal(memory.highest, FULL);
});

test("멈춘 화면에서는 컴퓨터만 나머지 털을 받아 바로 가장 곱게 그린다", async () => {
  const laptop = makeDog();
  await control(laptop).finest();
  assert.equal(laptop.level, FULL);
  assert.equal(laptop.strands(), 420000);

  const phone = makeDog();
  await control(phone, { touch: true }).finest();
  assert.equal(phone.strands(), 70000);
  assert.equal(phone.loads, 0);
  assert.equal(LEVELS[phone.level].light, false);
});

test("멈춘 화면에서 나머지 털을 못 받아도 처음 받은 털로 곱게 그린다", async () => {
  const dog = makeDog({ loadFails: true });
  await control(dog).finest();
  assert.equal(dog.level, FULL);
  assert.equal(dog.strands(), 70000);
});

test("멈춘 화면은 지금 모습을 먼저 보여 주고, 그사이 다시 움직이기 시작하면 털을 더 심지 않는다", async () => {
  const dog = makeDog();
  let isStill = true;
  const growing = control(dog).finest(() => isStill);
  assert.equal(dog.loads, 0, "바로 심으면 첫 장면이 늦어진다");
  isStill = false;
  await growing;
  assert.deepEqual([dog.loads, dog.level], [0, 0]);
});
