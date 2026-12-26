// 솜을 넣고 누빈 옷의 볼록함. 박음질 자리는 눌리고 그 사이는 솜이 부푼다.
import { clamp, smooth } from "./grid.js";

const PUCKER = 0.012; // 박음질 둘레에 잔주름이 지는 폭(m)

/** 가운데가 불룩하고 양 끝이 가파른 쿠션 모양. part = 칸의 시작 0 ~ 끝 1 */
const cushion = (part) => Math.sqrt(Math.max(0, 1 - Math.abs(part * 2 - 1) ** 2.4));

/**
 * @param relief 상품이나 종류에 적힌 누빔. kind = "rows"(가로줄) 또는 "diamond"(마름모), everyCm = 박음질 간격, highMm = 부푸는 높이,
 *   linesCm = 사진에서 잰 박음질 자리(목솔기에서 잰 길이). 있으면 everyCm 대신 쓴다
 * @returns (등 가운데에서 옆으로 잰 거리, 목솔기에서 잰 거리) => 올라오는 높이(m)
 */
export function makeRelief(relief) {
  if (!relief) return () => 0;
  const high = relief.highMm / 1000,
    every = (relief.everyCm ?? 5) / 100;
  if (relief.kind === "diamond")
    return (x, y) => {
      const a = Math.abs(Math.sin((Math.PI * (x + y)) / every)),
        b = Math.abs(Math.sin((Math.PI * (x - y)) / every));
      return high * Math.sqrt(a * b);
    };
  const lines = relief.linesCm?.map((v) => v / 100);
  return (x, y) => {
    let from = Math.floor(y / every) * every,
      to = from + every;
    if (lines) {
      const next = lines.findIndex((v) => v > y);
      from = next > 0 ? lines[next - 1] : next < 0 ? lines.at(-1) : 0;
      to = next < 0 ? from + every : lines[next];
    }
    const part = clamp((y - from) / (to - from), 0, 1),
      near = Math.min(y - from, to - y),
      fold = Math.sin(x / 0.0021 + Math.sin(x / 0.013) * 2.1 + from * 90); // 실이 당겨 생긴 잔주름
    return high * cushion(part) * (1 + 0.16 * fold * Math.exp(-near / PUCKER) * smooth(0, 0.004, near));
  };
}
