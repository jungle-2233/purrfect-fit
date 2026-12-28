// 옷이 강아지보다 얼마나 크거나 작은지에 따라 털이 눌리는 정도와 배 쪽 천이 지나가는 선을 정한다.
// 여유는 사이즈표처럼 몸에 수직으로 잰 둘레끼리 뺀 값이다. 다리는 넣지 않는다.
import { clamp, COLS, mix, smooth } from "./grid.js";

export const PUFF = 0.5; // 옷이 넉넉할 때 옷 밑에 남는 털 높이. 서 있던 높이의 몇 배
const NATURAL = 0.34; // 여유가 없어도 조이지 않으면 남는 털 높이
export const FLAT = 0.06; // 옷이 많이 작아 다 눌린 털 높이
const COMFORT = 0.05; // 여유가 이만큼(m)이면 털이 넉넉할 때만큼 선다
const TIGHTEST = 0.2; // 둘레가 이 비율만큼 모자라면 가장 조인 모습이다
const SLOPE = 0.3; // 배 쪽 천이 가슴에서 밑단으로 갈 때 몸 쪽으로 올라가는 기울기의 한도

/** @param ease 옷 둘레 - 몸 둘레(m), girth = 몸 둘레(m) */
export function pressBy(ease, girth) {
  const tight = clamp(-ease / (girth * TIGHTEST), 0, 1);
  return {
    tight,
    squash: tight > 0 ? mix(NATURAL, FLAT, tight) : mix(NATURAL, PUFF, clamp(ease / COMFORT, 0, 1)),
  };
}

/**
 * 배 쪽 천은 배의 오목한 선에 달라붙지 않고 가슴에서 밑단까지 완만하게 건너간다.
 * @param outer 점마다 가운데 선에서 옷까지의 거리, down = 점마다 목솔기에서 잰 길이
 * @param share 칸마다 등 가운데 0 ~ 배 가운데 1, tight = 줄마다 조이는 정도(0~1)
 * @returns 점마다 더 띄울 거리(m)
 */
export function bellyLine(outer, down, { rows, share, tight }) {
  const more = new Float32Array(rows * COLS);
  for (let c = 0; c < COLS; c++) {
    const weight = smooth(0.4, 0.8, share(c));
    if (!weight) continue;
    const at = (i) => i * COLS + c;
    let peak = (rows * 0.2) | 0; // 가슴에서 가장 불룩한 자리
    for (let i = peak; i < rows * 0.8; i++) if (outer[at(i)] > outer[at(peak)]) peak = i;
    const line = (i) => outer[at(peak)] - SLOPE * (down[at(i)] - down[at(peak)]);
    for (let i = peak; i < rows; i++)
      more[at(i)] = Math.max(0, line(i) - outer[at(i)]) * weight * (1 - tight[i]);
  }
  return more;
}
