// 옷감을 몸 위에 놓을 때 쓰는, 몸 겉면을 따라 잰 길이
import { clamp, mix } from "./grid.js";

/** 칸 c에서 from부터 뒤로 몸을 따라간다. 돌려준 함수는 길이(m) → 자리 s, to는 자리 s → 길이 */
export function walk(body, c, from, lay) {
  const STEP = 0.002,
    far = [0],
    at = (s) => body.place(s, c, body.read(body.R, s, c) + lay(s, c)).slice(),
    n = Math.ceil((from + 0.05) / STEP);
  let p = at(from);
  for (let i = 1; i <= n; i++) {
    const q = at(from - i * STEP);
    far.push(far[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]));
    p = q;
  }
  const path = (d) => {
    let i = 1;
    while (i < n && far[i] < d) i++;
    return from - (i - 1 + clamp((d - far[i - 1]) / (far[i] - far[i - 1]), 0, 1)) * STEP;
  };
  path.to = (s) => {
    const u = clamp((from - s) / STEP, 0, n - 1e-6);
    return mix(far[u | 0], far[(u | 0) + 1], u % 1);
  };
  return path;
}
