// 옷에 닿는 털과 살의 표시를 셰이더에 보낸다. 표시는 옷 만드는 방(workroom.js)에서 온다.
import * as THREE from "three";

const GONE = 255; // 안 보이는 털

/** 처음 받은 털의 수. 그 뒤의 털은 옆의 털 모양을 따라 더 심은 것이다(grow.js) */
export const firstHairs = ({ n, like }) => n - (like?.length ?? 0);
/** 앞에서부터 count올만 담은 털 자료 */
export const firstOf = ({ n, ...lists }, count) => ({
  ...Object.fromEntries(Object.entries(lists).filter(([name]) => name !== "like").map(([name, list]) => [name, list.slice(0, (list.length / n) * count)])),
  n: count,
});
/** 털을 더 심기만 해서 앞부분이 그대로인지. 미용하면 앞부분부터 달라진다 */
export const startsWith = (fur, was) => ["root", "pts"].every((key) => was[key].every((value, i) => value === fur[key][i]));

/**
 * @param dog { meta, skin, fur } 강아지 파일에서 읽은 값
 * @param U 강아지와 함께 쓰는 셰이더 값, fur·skin = 털과 살의 geometry
 */
export function createMarks({ dog, U, fur, skin }) {
  let worn = null; // 입은 옷 { dress, sheets, marked }(tailor.js). 안 입었으면 null
  let whole = false; // 털 모양을 통째로 다시 보내기로 했고 아직 안 그렸는지

  /** 살의 점마다 옷에 덮인 정도(aUnder)와 작은 옷에 눌린 정도(aPress) */
  function markSkin() {
    const n = skin.attributes.position.count,
      under = worn?.dress.under ?? new Uint8Array(n),
      press = worn?.dress.press ?? new Int8Array(n * 4);
    skin.setAttribute("aUnder", new THREE.BufferAttribute(under, 1));
    skin.setAttribute("aPress", new THREE.BufferAttribute(press, 4, true));
  }

  /** 아직 옷에 닿는지 안 본 털은 볼 때까지 모양을 따라 한 털과 똑같이 둔다. 따라 한 털도 안 봤으면 그리지 않는다 */
  function guess(from, laid) {
    const { n, like } = dog.fur,
      { K } = dog.meta,
      first = firstHairs(dog.fur),
      { aHide, aMove, aPress } = fur.attributes;
    for (let i = from; i < n; i++) {
      const old = i < first ? n : like[i - first];
      if (old >= from) {
        aHide.array[i * 4] = GONE;
        for (let k = 0; k < 4; k++) aMove.array[i * 4 + k] = GONE;
        continue;
      }
      for (const { array } of [aHide, aMove]) for (let k = 0; k < 4; k++) array[i * 4 + k] = array[old * 4 + k];
      aPress.array[i] = aPress.array[old];
      if (aHide.array[i * 4 + 1]) for (let k = 0; k < K; k++) laid[i * K + k] = laid[old * K + k];
    }
  }

  /** 털마다의 표시와 옷 위에 눕힌 털의 모양을 옮겨 적는다 */
  function write({ from, to, hide, move, press, shapes }, laid) {
    const { K } = dog.meta,
      { pts } = dog.fur,
      { aHide, aMove, aPress } = fur.attributes;
    for (let i = from, o = 0; i < to; i++) {
      if (hide[(i - from) * 4 + 1]) {
        for (let k = 0; k < K; k++) laid[i * K + k] = shapes[o + k];
        o += K;
      } else if (aHide.array[i * 4 + 1]) {
        for (let k = i * K; k < i * K + K; k++) laid[k] = pts[k]; // guess에서 눕혔는데 눕는 털이 아니었다
      }
    }
    aHide.array.set(hide, from * 4);
    aMove.array.set(move, from * 4);
    aPress.array.set(press, from);
  }

  /** 표시를 통째로 바꾼다 */
  function send() {
    const { n, pts } = dog.fur;
    // 속성의 자료를 바꿔 끼우려면 그래픽 카드에 올린 옛 자료를 먼저 버려야 한다
    fur.dispose();
    fur.setAttribute("aHide", new THREE.InstancedBufferAttribute(new Uint8Array(n * 4), 4, true));
    fur.setAttribute("aMove", new THREE.InstancedBufferAttribute(new Uint8Array(n * 4), 4));
    fur.setAttribute("aPress", new THREE.InstancedBufferAttribute(new Int8Array(n), 1, true));
    const { value: shapes } = U.uPts;
    shapes.image.data.set(pts);
    for (const sheet of worn?.sheets ?? []) write(sheet, shapes.image.data);
    if (worn) guess(worn.marked, shapes.image.data);
    shapes.clearUpdateRanges();
    shapes.needsUpdate = whole = true;
    shapes.onUpdate = () => (whole = false);
  }

  /** 새로 본 털의 모양만 그래픽 카드로 보낸다 */
  function sendShapes(from, to) {
    if (whole) return;
    const { value: shapes } = U.uPts,
      { width } = shapes.image,
      { K } = dog.meta;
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
    /** 옷을 갈아입었을 때. 벗었으면 null */
    put(next) {
      worn = next;
      skin.dispose();
      markSkin();
      send();
    },
    /** 입은 옷에서 더 본 털의 표시가 왔을 때 */
    add(sheet) {
      write(sheet, U.uPts.value.image.data);
      sendShapes(sheet.from, sheet.to);
      for (const name of ["aHide", "aMove", "aPress"]) {
        const list = fur.attributes[name];
        list.addUpdateRange(sheet.from * list.itemSize, (sheet.to - sheet.from) * list.itemSize);
        list.needsUpdate = true;
      }
    },
    /** 털을 더 심거나 잘라 털 자료가 바뀌었을 때 */
    refur: send,
  };
}
