// 판초의 옷본: 사이즈표의 cm대로 자른 납작한 앞판과 뒤판. x는 옆, y는 목솔기에서 아래로(m)
import { clamp, mix } from "./grid.js";

export const BACK = 80; // 뒤판의 가로 칸 수
const FRONT = 40;
export const AROUND = BACK + FRONT;
export const ROWS = 21; // 목솔기에서 밑단까지

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] ?? 0) - (b[2] ?? 0));
export const lerp = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

/** 꺾은선을 길이가 같은 n칸으로 나눈다. */
function divide(points, n) {
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + dist(points[i], points[i - 1]));
  return Array.from({ length: n + 1 }, (_, k) => {
    const u = (s.at(-1) * k) / n;
    let i = 1;
    while (i < points.length - 1 && s[i] < u) i++;
    return lerp(points[i - 1], points[i], clamp((u - s[i - 1]) / (s[i] - s[i - 1]), 0, 1));
  });
}

/**
 * @param spare 비스듬한 목 때문에 남는 등 길이(m). 옷깃 밑으로 넣는다
 * @returns back·front: 옷본의 줄마다 놓인 점, rest: 옷본에서 잰 두 점의 거리(옆솔기를 넘으면 두 판에서 잰 값을 더한다)
 */
export function cutPoncho(shape, size, spare) {
  const back = size.backCm / 100,
    neckLen = size.neckCm / 100,
    wide = size.widthCm / 200,
    hemHalf = wide * shape.hemHalf,
    tipY = back * shape.tipY;
  const outB = divide(
      [
        [-wide, tipY],
        [-hemHalf, back],
        [hemHalf, back],
        [wide, tipY],
      ],
      BACK,
    ),
    outF = divide(
      Array.from({ length: 41 }, (_, i) => {
        const x = mix(wide, -wide, i / 40);
        return [x, tipY + (shape.frontLength * back - tipY) * (1 - (Math.abs(x) / wide) ** 2.2)];
      }),
      FRONT,
    );
  const PB = Array.from({ length: ROWS }, (_, i) =>
      outB.map((q, j) => {
        const u = (j / BACK) * 2 - 1;
        return lerp([(u * neckLen) / 4, spare * (1 - u * u)], q, i / (ROWS - 1));
      }),
    ),
    PF = Array.from({ length: ROWS }, (_, i) =>
      outF.map((q, j) => lerp([((1 - (j / FRONT) * 2) * neckLen) / 4, 0], q, i / (ROWS - 1))),
    );
  const cut = (i, j, front) => (front ? PF[i][(j || AROUND) - BACK] : PB[i][j]),
    rest = (i, j, i2, j2) => {
      if (j <= BACK && j2 <= BACK && Math.abs(j - j2) < BACK / 2)
        return dist(cut(i, j, false), cut(i2, j2, false));
      const fj = j >= BACK || j === 0,
        fk = j2 >= BACK || j2 === 0;
      if (fj && fk) return dist(cut(i, j, true), cut(i2, j2, true));
      const [bi, bj, fi, k] = fj ? [i2, j2, i, j] : [i, j, i2, j2],
        seam = Math.abs(bj - BACK) < BACK / 2 ? BACK : 0;
      return Math.hypot(
        dist(cut(bi, bj, false), cut(bi, seam, false)) + dist(cut(fi, k, true), cut(fi, seam, true)),
        dist(cut(bi, seam, false), cut(fi, seam, false)),
      );
    };
  return { back: PB, front: PF, wide, rest };
}
