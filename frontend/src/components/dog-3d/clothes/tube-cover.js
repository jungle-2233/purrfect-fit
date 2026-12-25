// 옷이 몸의 어디를 덮는지 적은 표. 털과 살을 숨길 때 쓴다(hair.js).
import { clamp, COLS, mix } from "./grid.js";

const CR = 180; // 앞뒤 방향 칸 수

/**
 * 몸통 옷의 덮인 자리 표를 만든다.
 * @param cloth tube.js가 만든 옷 겉면
 * @returns r: 가운데 선에서 옷까지의 거리, edge: 옷 가장자리까지의 거리(음수면 옷 밖), low~high: 표가 다루는 앞뒤 자리
 */
export function coverTube(body, cloth) {
  const { rows, neck, collar, thick, sAt, rBody, off, down, lens, hole, ring0, sleeved } = cloth,
    { press } = body,
    N = rows * COLS;
  const coverR = new Float32Array(CR * COLS),
    coverE = new Float32Array(CR * COLS).fill(-1),
    sLow = Math.min(...sAt.subarray(N - COLS)) - 0.004,
    sHigh = neck + (collar ? collar * 0.92 : 0.002);
  for (let c = 0; c < COLS; c++) {
    let i = rows - 1;
    for (let k = 0; k < CR; k++) {
      const s = mix(sLow, sHigh, k / (CR - 1)),
        q = k * COLS + c;
      if (s > neck) {
        const f = (s - neck) / Math.max(collar, 1e-4),
          rb = body.read(body.R, s, c);
        coverR[q] = Math.max(rb + press * 0.4 + thick * 0.6, ring0[c] * (1 - 0.1 * f));
        coverE[q] = sHigh - s;
        continue;
      }
      while (i > 0 && sAt[(i - 1) * COLS + c] <= s) i--;
      if (i === rows - 1 && s < sAt[i * COLS + c]) {
        coverE[q] = s - sAt[i * COLS + c];
        coverR[q] = rBody[i * COLS + c] + off[i * COLS + c];
        continue;
      }
      const a = Math.max(0, i - 1) * COLS + c,
        b = i * COLS + c,
        w = clamp((s - sAt[b]) / Math.max(1e-6, sAt[a] - sAt[b]), 0, 1);
      coverR[q] = mix(rBody[b] + off[b], rBody[a] + off[a], w);
      coverE[q] = Math.min(
        lens[c] - mix(down[b], down[a], w),
        sleeved ? 1 : mix(hole[b], hole[a], w),
        collar ? 1 : sHigh - s + 0.0005,
      );
    }
  }
  return { rows: CR, r: coverR, edge: coverE, low: sLow, high: sHigh };
}
