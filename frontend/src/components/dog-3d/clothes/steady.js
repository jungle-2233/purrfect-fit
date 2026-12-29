// 큰 옷의 주름이 주머니와 단추를 접어 삼키지 않게 한다. 진짜 옷에서도 천을 덧댄 자리는 뻣뻣해서 주름이 그 옆으로 비켜 간다.
import { blur, clamp, COLS, mix, smooth } from "./grid.js";
import { pocketPatches } from "./place.js";
import { makeSurface } from "./surface.js";

const SOFT = 6; // 주름을 이만큼의 칸에 걸쳐 고르게 편다
const BESIDE = 1.6; // 부품의 둘레로 이만큼(cm)까지 편다
const SAMPLES = 48; // 부품이 놓인 네모를 나눠 어느 칸인지 찾는 수

/**
 * pos의 천을 부품이 놓일 자리에서만 매끈하게 편다.
 * @param pos 옷감의 점마다 자리(rows × COLS). 바로 고친다
 * @param cloth { rows, share, wants, lens, hole } surface.js가 자리를 찾을 때 쓰는 값
 * @param parts 상품에 적힌 부품(parts.js)
 */
export function steady(pos, cloth, parts) {
  const { rows } = cloth,
    { pockets, buttons } = parts ?? {},
    areas = [];
  if (pockets) areas.push(pockets);
  if (buttons?.atCm && !buttons.onMm)
    areas.push({ ...buttons, heightCm: buttons.widthCm ?? 1.3, widthCm: buttons.widthCm ?? 1.3 });
  if (!areas.length) return;
  const soft = [0, 1, 2].map((k) =>
      blur(
        Float32Array.from({ length: rows * COLS }, (_, e) => pos[e * 3 + k]),
        rows,
        COLS,
        SOFT,
        SOFT,
      ),
    ),
    surface = makeSurface({ ...cloth, spot: (e) => soft.map((axis) => axis[e]) }),
    marks = new Float32Array(rows * COLS);
  for (const { atCm, widthCm, heightCm } of areas) {
    const [w, h] = [widthCm + BESIDE * 2, heightCm + BESIDE * 2];
    for (const on of pocketPatches(surface, { atCm, widthCm: w, heightCm: h }))
      for (let n = 0; n <= SAMPLES; n++)
        for (let q = 0; q <= SAMPLES; q++) {
          const [c, y] = on(((n / SAMPLES - 0.5) * w) / 100, ((q / SAMPLES - 0.5) * h) / 100),
            col = ((Math.round(c) % COLS) + COLS) % COLS,
            row = clamp(Math.round((y / cloth.lens[col]) * (rows - 1)), 0, rows - 1);
          marks[row * COLS + col] = 1;
        }
  }
  const much = blur(marks, rows, COLS, 2, 2);
  for (let e = COLS; e < rows * COLS; e++) {
    const share = smooth(0.1, 0.45, much[e]) * smooth(0, 6, e / COLS); // 목솔기는 그대로 둔다
    for (let k = 0; k < 3 && share; k++) pos[e * 3 + k] = mix(pos[e * 3 + k], soft[k][e], share);
  }
}
