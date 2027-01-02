// 기기가 매끄럽게 그릴 수 있는 데까지 털을 조금씩 늘린다. 단계는 dog.js의 LEVELS에 있다.
import { LEVELS } from "./dog.js";

const FULL = LEVELS.length - 1;
const SHADED = LEVELS.findIndex((level) => !level.light); // 털끼리의 그림자를 켜는 첫 단계
const GOOD_MS = 17.4; // 한 장면이 이보다 빠르면(약 58장면/초) 한 단계 올려 본다
const BAD_MS = 19; // 잘 그리던 단계가 이보다 느려지면(약 53장면/초) 한 단계 내린다
const SETTLE_MS = 500; // 단계를 바꾸고 털이 다 늘어날 때까지는 세지 않는다
const LOOK_MS = 600; // 그 뒤 이만큼 재서 정한다
const SKIP = 2; // 잴 때마다 가장 느린 장면 몇 개는 뺀다. 화면의 다른 일 때문에 잠깐 끊긴 것이다
const SHOW_MS = 100; // 멈춘 화면은 지금 모습을 먼저 보여 주고, 이만큼 뒤에 털을 더 심는다
const REST_MS = 5000; // 내려온 뒤 이만큼 쉬었다가 한 번만 다시 올려 본다

/** 이 기기에서 올라갈 수 있는 단계. 강아지를 바꾸거나 다른 화면에 갔다 와도 기억하고, 새로고침하면 다시 잰다. */
const thisDevice = { highest: FULL };

/** 휴대폰과 태블릿은 멈춘 화면에서 속도를 잴 수 없으므로, 처음 받은 털까지만 쓴다. */
function isTouch() {
  return window.matchMedia("(pointer: coarse)").matches;
}

/**
 * 가장 가벼운 단계에서 시작해, 매끄러우면 한 단계씩 올리고 버벅이면 되돌아간다. 두 번 버벅인 단계로는 다시 올라가지 않는다.
 * 다 올라간 뒤에도 계속 재서, 기기가 뜨거워져 느려지면 내린다.
 * @param warm (단계) => Promise. 그 단계의 셰이더를 미리 준비한다
 * @param isCrowded () => 그리기 말고 다른 계산이 많은지. 이때 버벅인 것은 세지 않고 나중에 다시 올려 본다
 */
export function keepSmooth(
  getDog,
  { redraw, warm, signal, isCrowded = () => false, touch = isTouch(), device = thisDevice },
) {
  let ladder = LEVELS.map((_, level) => level); // 이 강아지가 쓸 수 있는 단계
  let { highest } = device;
  let frames = [];
  let since = 0;
  let climbing = false; // 방금 올린 단계를 처음 재는 중
  let rehearsing = false; // 털을 더 심기 전에, 심어도 되는지 무게만 재는 중
  let busy = false; // 털을 심거나 셰이더를 준비하는 중
  let slow = 0; // 연달아 느렸던 횟수
  let restUntil = 0;
  const falls = {}; // 단계마다 버벅여서 내려온 횟수

  const above = (level) => ladder.find((next) => next > level && next <= highest);
  const below = (level) => ladder.findLast((next) => next < level) ?? level;

  function restart() {
    frames = [];
    since = 0;
  }

  function change(level, slowly) {
    getDog().setLevel(level, slowly);
    slow = 0;
    restart();
    redraw();
  }

  function limitTo(level) {
    highest = level;
    if (ladder.length === LEVELS.length) device.highest = level; // 털이 적은 강아지에서 잰 것은 다른 강아지에 맞지 않는다
  }

  /** level에서 버벅인 것을 센다. 두 번째면 그 뒤로는 last까지만 올라간다 */
  function count(level, last) {
    if (isCrowded()) return;
    falls[level] = (falls[level] ?? 0) + 1;
    if (falls[level] > 1) limitTo(last);
  }

  function fall(now) {
    const { level } = getDog();
    if (level === ladder[0]) return;
    count(level, below(level));
    climbing = false;
    restUntil = now + REST_MS;
    change(below(level), true);
  }

  /** 털을 끝까지 심는다. 못 심으면 처음 받은 털로 갈 수 있는 단계만 남긴다. */
  async function loadRest() {
    try {
      await getDog().loadAll(signal);
    } catch {
      const { loaded } = getDog();
      ladder = ladder.filter((level) => LEVELS[level].strands <= loaded || !LEVELS[level].light);
    }
  }

  async function climb(level) {
    busy = true;
    if (LEVELS[level].light !== LEVELS[getDog().level].light) await warm(level);
    busy = false;
    if (signal.aborted) return;
    climbing = true;
    change(level, true);
  }

  function rise() {
    const dog = getDog();
    const next = above(dog.level);
    if (next === undefined) return;
    if (ladder.length === LEVELS.length && LEVELS[next].strands > dog.loaded) {
      rehearsing = true;
      dog.rehearse(LEVELS[next].strands);
    } else {
      climb(next);
    }
  }

  /** 연습이 매끄러웠으면 털을 더 심는다. 버벅였으면 심지 않는다. */
  async function endRehearsal(ms, now) {
    const dog = getDog();
    dog.rehearse(0);
    rehearsing = false;
    if (ms >= GOOD_MS) {
      count(above(dog.level), dog.level);
      restUntil = now + REST_MS;
      return;
    }
    busy = true;
    await loadRest();
    busy = false;
    restart();
  }

  return {
    reset: restart,
    /** 털을 늘릴 만큼 늘렸는지. 늘리는 동안에는 화면이 조금씩 끊길 수 있다 */
    get isSettled() {
      return !busy && !rehearsing && !climbing && (above(getDog().level) === undefined || performance.now() < restUntil);
    },
    /** 움직이지 않을 때는 속도를 잴 수 없고 가끔만 그리므로, 이 기기에서 가장 고운 단계로 바로 올린다. 털을 심는 동안 다시 움직이기 시작했으면 올리지 않는다. */
    async finest(isStill = () => true) {
      const dog = getDog();
      if (!touch && LEVELS[highest].strands > dog.loaded) {
        await new Promise((next) => { setTimeout(next, SHOW_MS); });
        if (signal.aborted || !isStill()) return;
        await loadRest();
      }
      if (signal.aborted || !isStill()) return;
      const top = Math.min(highest, touch ? SHADED : FULL);
      const best = ladder.findLast((level) => level <= top);
      if (dog.level < best) change(best);
    },
    measure(ms, now) {
      since ||= now;
      if (now - since < SETTLE_MS) return;
      if (ms < 1000) frames.push(ms);
      if (now - since < SETTLE_MS + LOOK_MS || frames.length < 12) return;
      const counted = frames.sort((a, b) => a - b).slice(0, -SKIP);
      const average = counted.reduce((a, b) => a + b, 0) / counted.length;
      restart();
      if (busy) return;
      if (rehearsing) {
        endRehearsal(average, now);
      } else if (average < GOOD_MS) {
        climbing = false;
        slow = 0;
        if (now > restUntil) rise();
      } else if (climbing) {
        fall(now);
      } else {
        slow = average > BAD_MS ? slow + 1 : 0;
        if (slow > 1) fall(now);
      }
    },
  };
}
