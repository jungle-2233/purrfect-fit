// 짧은 털 사이로 비치는 살을 둘레의 털 색으로 물들인다. 긴 털 밑에서는 안 보이던 살이 그대로면 털 사이가 거뭇거뭇하다.
import { clamp, mix } from "./shapes.js";

const CELL = 0.008; // 살 둘레의 털을 모아 보는 칸(m)
export const SEEN = 40000; // 앞의 이만큼만 봐도 색과 길이는 충분히 고르다
const FEW = 16; // 살의 점마다 기억해 둘 털의 수

/**
 * 살의 점마다 둘레의 털을 찾아 둔다. 강아지가 올 때 한 번만 한다
 * @param skin 살 { pos, col, wgt }. dog.bin의 sPos, sCol, sWgt. 바꾸지 않는다
 * @returns 남은 털의 몫(left)을 넣으면 살의 색과, 털 높이를 고친 뼈 무게를 돌려주는 함수(sCol, sWgt와 같은 형식)
 */
export function readSkin({ pos, col, wgt }, { root, col: hair }, { lo, size }) {
  const n = pos.length / 3, seen = Math.min(SEEN, root.length / 4), cells = new Map(), cellOf = (x, y, z) => (Math.floor(x / CELL) + 200) * 160000 + (Math.floor(y / CELL) + 200) * 400 + Math.floor(z / CELL) + 200;
  for (let i = 0; i < seen; i++) {
    const cell = cellOf(...[0, 1, 2].map((k) => (root[i * 4 + k] / 65535) * size[k] + lo[k])), list = cells.get(cell);
    if (list) list.push(i); else cells.set(cell, [i]);
  }
  const near = new Int32Array(n * FEW).fill(-1), color = col.slice();
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (!wgt[o + 3]) continue; // 발톱과 코처럼 털이 없는 자리
    const found = [];
    for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) found.push(...(cells.get(cellOf(pos[i * 3] + x * CELL, pos[i * 3 + 1] + y * CELL, pos[i * 3 + 2] + z * CELL)) ?? []));
    if (!found.length) continue;
    const every = Math.max(1, found.length / FEW), sum = [0, 0, 0]; let count = 0;
    for (let k = 0; k < Math.min(FEW, found.length); k++) near[i * FEW + k] = found[Math.floor(k * every)];
    for (const j of found) { for (let k = 0; k < 3; k++) sum[k] += hair[j * 4 + k]; count++; }
    for (let k = 0; k < 3; k++) color[o + k] = sum[k] / count;
    color[o + 3] = 240;
  }
  return (left) => {
    const high = wgt.slice(), tone = col.slice();
    for (let i = 0; i < n; i++) {
      let sum = 0, count = 0;
      for (let k = i * FEW; k < i * FEW + FEW && near[k] >= 0; k++) { sum += left[near[k]]; count++; }
      if (!count) continue;
      const much = clamp((1 - sum / count) * 2.5, 0, 1); // 털이 그대로인 눈과 코 둘레는 살도 원래 색으로 둔다
      for (let k = i * 4; k < i * 4 + 4; k++) tone[k] = mix(col[k], color[k], much);
      high[i * 4 + 3] = clamp((wgt[i * 4 + 3] * sum) / count, 3, 255); // 그림자를 드리우는 털의 높이. 그대로 두면 짧게 깎은 몸이 제 그림자에 덮여 회색이 된다
    }
    return { col: tone, wgt: high };
  };
}
