// 미용실. 강아지의 털을 고른 컷으로 바꾸고, 앞 모습에서 새 모습으로 한 올씩 이어지게 한다.
import * as THREE from "three";
import { createBarber } from "./barber.js";
import { partsOf, readBody } from "./body.js";
import { readCoat } from "./cut.js";
import { readCut } from "./cuts.js";
import { describe } from "./describe.js";

const TURN = 0.55; // 새 모습으로 바뀌는 시간(초)
const LIT = 0.4; // 짧아진 털의 뿌리와 살까지 빛이 드는 정도. 0이면 짧은 털이 거뭇하고, 1이면 하얗게 날아간다

export const salonUniforms = () => {
  const blank = new THREE.DataTexture(new Uint32Array(1), 1, 1, THREE.RedIntegerFormat, THREE.UnsignedIntType);
  blank.internalFormat = "R32UI";
  blank.needsUpdate = true;
  return { uShorn: { value: 0 }, uEven: { value: 0 }, uTurn: { value: 1 }, uWas: { value: blank } }; // 다듬은 털인지, 털에 그림자를 안 그리는 단계인지, 새 모습으로 바뀐 정도, 바뀌기 전 털의 모양
};

/**
 * @param dog { meta, reach, a: dog.bin의 배열, fur: 화면의 털, eye·nose: 눈과 코의 처음 자리, motion }
 * @param put 털 자료를 바꾼 뒤 그래픽 카드에 새로 올리는 함수. keep이 true면 앞의 털 모양을 지우지 않고 돌려준다
 */
export function createSalon({ meta, reach, a, fur, eye, nose, motion }, { U, hair, skin, put, redraw }) {
  const bare = { col: a.sCol.slice(), wgt: a.sWgt.slice() }, blank = U.uWas.value, arrays = { ...a, sCol: bare.col, sWgt: bare.wgt, EyeP: eye, NoseP: nose };
  let whole = { ...fur }, fit = null, look = null, barber = null, seated = false, faces = [], asked = 0, short = 0, from = null, to = null, measured = null;

  function sit() {
    if (seated || !fit) return;
    seated = true;
    barber ??= createBarber({ meta, reach, arrays });
    barber.seat(whole, fit, readCoat(whole, reach, partsOf(meta.bones)));
    barber.warm(faces);
  }
  const paint = (t) => {
    for (const key of ["col", "wgt"]) {
      const list = key === "col" ? a.sCol : a.sWgt, x = from.skin[key], y = to.skin[key];
      if (t >= 1) list.set(y); else for (let i = 0; i < list.length; i++) list[i] = x[i] + (y[i] - x[i]) * t;
    }
    skin.attributes.aCol.needsUpdate = skin.attributes.aWgt.needsUpdate = true;
    U.uShorn.value = from.shorn + (to.shorn - from.shorn) * t;
  };
  /** 털을 바꿔 끼운다. 앞 모습은 다 바뀔 때까지 그래픽 카드에 남겨 둔다 */
  function wear(next, shorn, wanted) {
    const slowly = wanted && fur.n === whole.n; // 털을 더 심은 뒤에는 앞 모습과 짝이 맞지 않는다
    const was = { root: fur.root, col: fur.col, nor: fur.nor }, n = fur.n, long = new Uint16Array(n * 2);
    if (to) paint(1);
    from = { skin: { col: a.sCol.slice(), wgt: a.sWgt.slice() }, shorn: U.uShorn.value };
    to = { skin: next.skin, shorn };
    const old = slowly ? U.uPts.value : null;
    if (U.uWas.value !== blank) U.uWas.value.dispose();
    U.uWas.value = old ?? blank;
    if (old) {
      for (let i = 0; i < n; i++) { long[i * 2] = was.root[i * 4 + 3]; long[i * 2 + 1] = was.col[i * 4 + 3] * 257; }
      hair.setAttribute("aWas", new THREE.InstancedBufferAttribute(was.nor, 4, true));
      hair.setAttribute("aLong", new THREE.InstancedBufferAttribute(long, 2, true));
    }
    const { root, col, pts, nor, ears } = next;
    Object.assign(motion, { earHang: ears.hang, earSize: ears.size }, !slowly && { earHung: ears.hang, earSized: ears.size });
    Object.assign(fur, whole, { root, col, pts, nor });
    put(!!old);
    U.uTurn.value = old ? 0 : 1;
    if (!old) paint(1);
    redraw();
  }

  async function change(next, slowly) {
    const mine = ++asked;
    look = next;
    if (next) sit();
    else barber?.stop();
    const made = next ? await barber.cut(next) : { ...whole, skin: bare, ears: { hang: 0, size: 1 }, short: 0 };
    if (mine !== asked || !made) return null;
    wear(made, next ? LIT : 0, slowly);
    short = made.short;
    return { short };
  }

  return {
    get look() { return look; },
    /**
     * @param next 컷(cuts.js). null이면 원래 털
     * @returns 이 컷으로 바꿨으면 { short 모양을 채우지 못한 털의 비율 }, 그사이 다른 컷을 골랐으면 null
     */
    async groom(next, slowly = true) {
      if (next !== look) return change(next, slowly);
      sit(); // 원래 털이면 미리 앉혀만 두어, 처음 누른 컷도 바로 바뀌게 한다
      return { short };
    },
    /** 카드에 있는 컷들. 처음 누른 컷도 바로 바뀌게 미리 준비한다 */
    prepare(cuts) {
      faces = [...new Set(cuts.map((cut) => readCut(cut).face))].filter((face) => !face.own);
      if (seated) barber.warm(faces);
      else sit();
    },
    /** 치수가 바뀌었다. 털의 자리가 달라져 다시 자른다 */
    setFit(next) {
      if (JSON.stringify(next) === JSON.stringify(fit)) return;
      fit = next;
      seated = false;
      if (look) change(look, false);
    },
    /** 털을 더 심었다. 미용한 강아지면 새 털까지 자른 다음 바꾼다 */
    async grew(grown) {
      whole = { ...grown };
      seated = false;
      if (look) return change(look, false);
      Object.assign(fur, grown);
      put();
    },
    get whole() { return whole; },
    /** 견종과 털의 생김새(describe.js). 어떤 컷이 맞는지 고를 때 쓴다 */
    describe: () => describe(meta, whole, reach),
    /** 지금 털끝들의 자리와 머리의 크기. 그림에 담을 만큼을 재는 데 쓴다. tips는 [뼈의 이름, 그 뼈에서 본 자리(m), 머리나 귀인지] */
    outline() {
      if (measured?.fit !== fit) measured = { fit, body: readBody({ meta, a: arrays }, fit) };
      const { head: { half }, bone, at } = measured.body, { lo, size, K, bones } = meta, parts = partsOf(bones), tips = [];
      for (let i = 0; i < fur.n; i += Math.ceil(fur.n / 3000)) {
        const o = i * 4, long = (fur.root[o + 3] / 65535) * reach, tip = fur.pts[i * K + K - 1], { name } = bones[fur.bone[o]];
        const from = at([0, 1, 2].map((k) => (fur.root[o + k] / 65535) * size[k] + lo[k]));
        tips.push([name, from.map((v, k) => (v + (((tip >>> (9 * k)) & 511) / 255 - 1) * long - bone[name][k]) * fit.scale), /^[23]$/.test(parts[fur.bone[o]])]);
      }
      return { tips, head: Math.cbrt(half[0] * half[1] * half[2]) * fit.scale };
    },
    /** @returns 아직 바뀌는 중인지 */
    update(dt) {
      if (U.uTurn.value >= 1) return false;
      U.uTurn.value = Math.min(1, U.uTurn.value + dt / TURN);
      paint(U.uTurn.value);
      if (U.uTurn.value >= 1) { U.uWas.value.dispose(); U.uWas.value = blank; }
      return true;
    },
    close() { barber?.close(); U.uWas.value.dispose(); blank.dispose(); },
  };
}
