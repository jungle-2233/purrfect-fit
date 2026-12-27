// 옷에 닿는 털과 살의 표시를 셰이더에 보낸다. 털이 늘어나면 새로 그리는 털만 이어서 본다.
import * as THREE from "three";
import { fitFur } from "./hair.js";

const CHUNK = 8000; // 옷을 만들 때 한 번에 보는 털 수(turns.js)

/**
 * @param dog { meta, skin, fur } 강아지 파일에서 읽은 값
 * @param U 강아지와 함께 쓰는 셰이더 값, fur·skin = 털과 살의 geometry
 */
export function createMarks({ dog, U, fur, skin }) {
  let touch = null; // 지금 입은 옷에 닿는지 볼 때 쓰는 표(dress.js). 안 입었으면 null
  let sheet = null; // 털마다의 표시. hide·move·press = 털 geometry의 aHide·aMove·aPress, laid = 그릴 털의 모양
  let shown = 0; // 지금 그리는 털 수
  let marked = 0; // 표시해 둔 털 수
  let whole = false; // 털 모양을 통째로 다시 보내기로 했고 아직 안 그렸는지

  const blank = () => ({
    hide: new Uint8Array(dog.fur.n * 4),
    move: new Uint8Array(dog.fur.n * 4),
    press: new Int8Array(dog.fur.n),
    laid: dog.fur.pts.slice(),
  });
  /** 털을 더 받으면 자료가 길어진다. 앞부분은 같으므로 count올까지 표시해 둔 것을 옮긴다 */
  function extend(old, count) {
    const next = blank();
    next.hide.set(old.hide.subarray(0, count * 4));
    next.move.set(old.move.subarray(0, count * 4));
    next.press.set(old.press.subarray(0, count));
    next.laid.set(old.laid.subarray(0, count * dog.meta.K));
    return next;
  }
  function look(on, { hide, move, press, laid }, from, to) {
    const style = { curl: U.uCurl.value, long: U.uFurLong.value },
      moves = { mark: on.moved, out: move };
    fitFur(on.body, on.grid, on.cover, dog.fur, laid, moves, style, hide, press, from, to);
  }

  /** 살의 점마다 옷에 덮인 정도(aUnder)와 작은 옷에 눌린 정도(aPress) */
  function markSkin() {
    const n = skin.attributes.position.count,
      under = touch?.cover.under ?? new Uint8Array(n),
      press = touch?.body.marks ?? new Int8Array(n * 4);
    skin.setAttribute("aUnder", new THREE.BufferAttribute(under, 1));
    skin.setAttribute("aPress", new THREE.BufferAttribute(press, 4, true));
  }

  /** 표시를 통째로 바꾼다 */
  function send(next, count) {
    fur.setAttribute("aHide", new THREE.InstancedBufferAttribute(next.hide, 4, true));
    fur.setAttribute("aMove", new THREE.InstancedBufferAttribute(next.move, 4));
    fur.setAttribute("aPress", new THREE.InstancedBufferAttribute(next.press, 1, true));
    const { value: shapes } = U.uPts;
    shapes.image.data.set(next.laid);
    shapes.clearUpdateRanges();
    shapes.needsUpdate = whole = true;
    shapes.onUpdate = () => (whole = false);
    sheet = { ...next, laid: shapes.image.data };
    marked = count;
    markMore();
  }

  /** 지금 그리는 털까지 이어서 표시한다 */
  function markMore() {
    if (!touch || marked >= shown) return;
    look(touch, sheet, marked, shown);
    if (marked) sendShapes(marked, shown);
    for (const name of ["aHide", "aMove", "aPress"]) {
      const list = fur.attributes[name];
      list.addUpdateRange(marked * list.itemSize, (shown - marked) * list.itemSize);
      list.needsUpdate = true;
    }
    marked = shown;
  }

  /** 털이 늘어날 때는 새로 그리는 털의 모양만 그래픽 카드로 보낸다. */
  function sendShapes(from, to) {
    if (whole) return;
    const { value: shapes } = U.uPts,
      { width } = shapes.image,
      K = dog.meta.K;
    // 구간은 한 줄 안에 있어야 하고, three.js가 점 하나를 값 네 개로 세므로 4를 곱한다
    for (let at = from * K; at < to * K;) {
      const end = Math.min(to * K, (Math.floor(at / width) + 1) * width);
      shapes.addUpdateRange(at * 4, (end - at) * 4);
      at = end;
    }
    shapes.needsUpdate = true;
  }

  markSkin();
  return {
    /** 새 옷에 닿는 털을 미리 표시해 둔다. put에 넘기면 바뀐다 */
    *prepare(next) {
      let ready = blank(),
        count = 0;
      while (count < shown) {
        yield;
        if (ready.press.length !== dog.fur.n) ready = extend(ready, count);
        const to = Math.min(shown, count + CHUNK);
        look(next, ready, count, to);
        count = to;
      }
      return { touch: next, sheet: ready, count };
    },
    /** @param ready prepare의 결과. 벗을 때는 null */
    put(ready) {
      touch = ready?.touch ?? null;
      // 속성의 자료를 바꿔 끼우려면 그래픽 카드에 올린 옛 자료를 먼저 버려야 한다
      fur.dispose();
      skin.dispose();
      markSkin();
      send(ready?.sheet ?? blank(), ready?.count ?? 0);
    },
    /** 털을 더 받아 털 자료가 바뀌었을 때 */
    refur() {
      send(touch ? extend(sheet, marked) : blank(), touch ? marked : 0);
    },
    /** 그리는 털 수가 바뀌었을 때 */
    show(strands) {
      shown = strands;
      markMore();
    },
  };
}
