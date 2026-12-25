// 기기가 매끄럽게 그릴 수 있는 만큼만 털을 곱게 그린다. 단계는 dog.js의 LEVELS에 있다.
import { LEVELS } from "./dog.js";

const FULL = LEVELS.length - 1; // 나머지 털 파일(dog-more.bin)이 있어야 하는 단계
const GOOD_MS = 17.4; // 한 장면이 이보다 빠르면(약 58장면/초) 한 단계 곱게 그려 본다
const BAD_MS = 20.5; // 이보다 느리면(약 49장면/초) 한 단계 가볍게 그린다
const SETTLE_MS = 400; // 단계를 바꾼 직후의 끊김은 세지 않는다
const LOOK_MS = 1000; // 그 뒤 이만큼 재서 정한다

/** 휴대폰과 태블릿은 칸이 작아 차이가 거의 안 보이므로, 큰 파일을 받아야 하는 마지막 단계는 쓰지 않는다. */
export function topLevel() {
  return window.matchMedia("(pointer: coarse)").matches ? FULL - 1 : FULL;
}

/** 가장 가벼운 단계에서 시작해, 매끄러우면 한 단계씩 곱게 그리고 버벅이면 되돌아가 거기에 머문다. */
export function keepSmooth(getDog, top, redraw, signal) {
  let highest = top;
  let frames = [];
  let since = 0;
  let loading = null;

  function restart() {
    frames = [];
    since = 0;
  }

  function change(level) {
    getDog().setLevel(level);
    restart();
    redraw();
  }

  /** 나머지 털을 받은 뒤 마지막 단계로 올린다. 못 받으면 그 아래 단계까지만 쓴다. */
  function goFull() {
    loading ??= getDog()
      .loadAll(signal)
      .then(() => {
        if (!signal.aborted && highest === FULL) change(FULL);
      })
      .catch(() => {
        highest = Math.min(highest, FULL - 1);
        if (!signal.aborted && getDog().level < highest) change(highest);
      });
  }

  function raise(level) {
    if (level === FULL) goFull();
    else change(level);
  }

  return {
    reset: restart,
    /** 움직이지 않을 때는 속도를 잴 수 없고 가끔만 그리므로, 이 기기에서 가장 고운 단계로 올린다. */
    finest() {
      if (getDog().level < highest) raise(highest);
    },
    measure(ms, now) {
      since ||= now;
      if (now - since < SETTLE_MS) return;
      if (ms < 1000) frames.push(ms);
      if (now - since < SETTLE_MS + LOOK_MS || frames.length < 12) return;
      const { level } = getDog();
      const average = frames.reduce((a, b) => a + b, 0) / frames.length;
      restart();
      if (average > BAD_MS && level > 0) {
        highest = level - 1;
        change(highest);
      } else if (average < GOOD_MS && level < highest) {
        raise(level + 1);
      }
    },
  };
}
