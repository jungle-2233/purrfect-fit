// 솜을 넣고 누빈 옷의 볼록함. 박음질 자리는 눌리고 그 사이는 솜이 부푼다.
import { clamp, smooth } from "./grid.js";

const PUCKER = 0.012; // 박음질 둘레에 잔주름이 지는 폭(m)

/** 가운데가 불룩하고 양 끝이 가파른 쿠션 모양. part = 칸의 시작 0 ~ 끝 1 */
const cushion = (part) => Math.sqrt(Math.max(0, 1 - Math.abs(part * 2 - 1) ** 2.4));

/**
 * @param relief 상품이나 종류에 적힌 누빔. kind = "rows"(가로줄) 또는 "diamond"(마름모), everyCm = 박음질 간격, highMm = 부푸는 높이,
 *   linesCm = 사진에서 잰 박음질 자리(목솔기에서 잰 길이). 있으면 everyCm 대신 쓴다
 * @returns (옷본에서 가운데에서 옆으로 잰 거리, 목솔기에서 아래로 잰 거리) => 올라오는 높이(m). 무늬와 같은 자리에서 읽어야 사진에 찍힌 박음질과 겹친다
 */
export function makeRelief(relief) {
  if (!relief || relief.map) return () => 0; // map은 wrap.js가 읽는다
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

/** 누빈 줄의 묶음마다: of = 옷본의 자리에서 줄과 직각으로 잰 거리, nth = 그 거리에 있는 칸의 번호, start = 그 칸이 시작하는 거리 */
function quiltLines({ kind, everyCm = 5, linesCm }) {
  const every = everyCm / 100,
    even = { nth: (v) => Math.floor(v / every), start: (n) => n * every };
  if (kind === "diamond") return [1, -1].map((way) => ({ of: (x, y) => y + x * way, ...even }));
  const lines = linesCm?.map((v) => v / 100);
  return [
    {
      of: (_, y) => y,
      ...(lines ? { nth: (v) => lines.filter((at) => at <= v).length, start: (n) => lines[n - 1] } : even),
    },
  ];
}

/**
 * 누빈 줄이 조각 위에서 지나는 길. 칸마다 줄을 따라 내려가며 누빈 줄을 넘는 자리를 찾는다.
 * @param at (줄, 칸) => 옷본의 자리(makeRelief와 같은 값), keep = 그 자리에 박을지
 * @returns [줄, 칸]의 목록들. 지나지 않는 칸은 null(stitches.js)
 */
export function quiltPaths(relief, { rows, cols, at, keep }) {
  if (!relief || relief.map) return [];
  return quiltLines(relief).flatMap(({ of, nth, start }) => {
    const paths = new Map();
    for (let j = 0; j < cols; j++) {
      let before = of(...at(0, j));
      for (let i = 1; i < rows; i++) {
        const here = of(...at(i, j)),
          [a, b] = [nth(before), nth(here)];
        for (let n = Math.min(a, b) + 1; n <= Math.max(a, b); n++) {
          const row = i - 1 + (start(n) - before) / (here - before);
          if (!paths.has(n)) paths.set(n, new Array(cols).fill(null));
          if (keep(row, j)) paths.get(n)[j] ??= [row, j];
        }
        before = here;
      }
    }
    return [...paths.values()];
  });
}
