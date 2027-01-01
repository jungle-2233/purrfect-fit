// 머리의 겉면. 컷의 덩어리(머리 공, 주둥이)를 부드럽게 잇고, 머리 살이 덩어리 밖으로 나온 자리는 살 위로 고르게 부풀린다.
// 그래서 어느 강아지든 맨살이나 살의 굴곡이 드러나지 않는다. 털마다 여러 번 물어보는 값이라, 만든 겉면은 칸에 나눠 적어 두고 읽는다.
import { clamp, mix } from "./shapes.js";

const ROUND = 64, TALL = 32; // 머리에서 본 방향의 칸 수(둘레, 높이)
const NEAR = 0.05; // 이웃한 방향의 거리를 섞는 폭(라디안)
const FLESH = 0.17; // 살의 굴곡은 이만큼 넓게 섞어 없앤다

/** 덩어리의 겉면까지의 대강의 거리(안쪽이 -) */
function depth({ at, half, square = 2, taper = 0 }, x, y, z) {
  const b = (y - at[1]) / half[1], wide = 1 + taper * clamp(b, -1, 1), a = (x - at[0]) / half[0] / wide, c = (z - at[2]) / half[2] / (1 + (wide - 1) * 0.5);
  const k = square === 2 ? Math.sqrt(a * a + b * b + c * c) : (Math.abs(a) ** square + Math.abs(b) ** square + Math.abs(c) ** square) ** (1 / square);
  if (k < 1e-6) return -Math.min(half[0], half[1], half[2]);
  const dx = x - at[0], dy = y - at[1], dz = z - at[2];
  return ((k - 1) / k) * Math.sqrt(dx * dx + dy * dy + dz * dz);
}
/** 두 덩어리를 k만큼 부드럽게 잇는다 */
const join = (a, b, k) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return mix(b, a, h) - k * h * (1 - h);
};

/** 컷의 덩어리들. (x, y, z) → 겉면까지의 거리(안쪽이 -) */
function lumpsOf({ head, muzzle, eyes, nose }, big, face) {
  const [side, up, rear] = face.puff, eye = eyes[0][2], chin = muzzle.at[1] - muzzle.half[1];
  const top = head.at[1] + head.half[1] + big * up, low = chin - big * face.chin, back = head.at[2] - head.half[2] - big * rear, front = mix(eye, nose[2], face.front);
  const ball = { at: [0, (top + low) / 2, (front + back) / 2], half: [head.half[0] + big * side, (top - low) / 2, (front - back) / 2], square: face.square, taper: face.taper };
  const m = big * face.snout, drop = big * (face.beard ?? 0);
  const snout = { at: [0, muzzle.at[1] - m * 0.12 - drop / 2, muzzle.at[2] - m * 0.1], half: [muzzle.half[0] + m * (face.wide ?? 1), muzzle.half[1] + m * 0.8 + drop / 2, muzzle.half[2] + m * 0.3], square: face.beard ? 2.8 : 2 };
  const soft = big * (face.soft ?? 0.55);
  // 콧수염: 코 양옆의 도톰한 덩어리 둘
  const w = big * (face.whisker ?? 0), whisker = { at: [muzzle.half[0] * 0.6 + w * 0.75, muzzle.at[1] - w * 0.25, mix(muzzle.at[2], nose[2], 0.25)], half: [w, w * 0.62, w * 0.66] };
  return (x, y, z) => {
    const plain = join(depth(ball, x, y, z), depth(snout, x, y, z), soft);
    return w ? join(plain, depth(whisker, Math.abs(x), y, z), w * 0.35) : plain;
  };
}

/** 방향마다 적은 거리를 가까운 방향끼리 섞는다. 빈 칸(0)은 건너뛰고, high가 크면 먼 쪽을 더 따른다 */
function blur(map, dirs, width, high = 0) {
  const n = map.length, out = new Float32Array(n), near = Math.cos(width * 2.4), k = 1 / (width * width), span = Math.ceil((width * 2.4 * TALL) / Math.PI);
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / ROUND), x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2];
    let sum = 0, count = 0;
    for (let j = Math.max(0, row - span) * ROUND, end = Math.min(TALL, row + span + 1) * ROUND; j < end; j++) {
      if (!map[j]) continue;
      const dot = x * dirs[j * 3] + y * dirs[j * 3 + 1] + z * dirs[j * 3 + 2];
      if (dot < near) continue;
      const w = Math.exp((dot - 1) * k) * (high ? map[j] ** high : 1);
      sum += w * map[j];
      count += w;
    }
    out[i] = count ? sum / count : 0;
  }
  return out;
}

/**
 * @param body body.js의 readBody
 * @param big 머리 반지름
 * @returns read(x, y, z, out)은 out에 [겉면까지의 거리(안쪽이 -), 바깥쪽 방향 세 값]을 적는다
 */
export function makeHead(body, big, face) {
  const { head, muzzle, skull } = body, inside = lumpsOf(body, big, face), n = ROUND * TALL;
  const cx = 0, cy = mix(head.at[1], muzzle.at[1], 0.3), cz = mix(head.at[2], muzzle.at[2], 0.3); // 여기에서 본 방향마다 겉면까지의 거리를 잰다
  const dirs = new Float32Array(n * 3), flesh = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = (((i % ROUND) + 0.5) / ROUND) * 2 * Math.PI, b = ((Math.floor(i / ROUND) + 0.5) / TALL) * Math.PI;
    dirs.set([Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a)], i * 3);
  }
  const across = (x, z) => ((Math.atan2(x, z) / (2 * Math.PI) + 1) % 1) * ROUND - 0.5, down = (y) => (Math.acos(clamp(y, -1, 1)) / Math.PI) * TALL - 0.5;
  for (let i = 0; i < skull.length; i += 3) {
    const x = skull[i] - cx, y = skull[i + 1] - cy, z = skull[i + 2] - cz, r = Math.hypot(x, y, z), k = clamp(Math.round(down(y / r)), 0, TALL - 1) * ROUND + ((Math.round(across(x, z)) + ROUND) % ROUND);
    flesh[k] = Math.max(flesh[k], r / big);
  }
  const skin = blur(flesh, dirs, FLESH, 8), least = big * (face.least ?? 0.2), far = big * 4.5, steps = 36, map = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2], hit = (r) => inside(cx + x * r, cy + y * r, cz + z * r) < 0;
    let a = far;
    while (a > 0 && !hit(a)) a -= far / steps;
    a = Math.max(0, a);
    for (let k = 0, b = a + far / steps; k < 6; k++) { const t = (a + b) / 2; if (hit(t)) a = t; else b = t; }
    map[i] = -join(-a, -(skin[i] ? skin[i] * big + least : 0), big * 0.12);
  }
  const smooth = blur(map, dirs, NEAR * 1.6), reach = (x, y, z) => {
    const u = across(x, z), v = down(y), u0 = Math.floor(u), v0 = clamp(Math.floor(v), 0, TALL - 2), fu = u - u0, fv = clamp(v - v0, 0, 1), left = (u0 + ROUND) % ROUND, right = (u0 + 1 + ROUND) % ROUND, row = v0 * ROUND;
    return mix(mix(smooth[row + left], smooth[row + right], fu), mix(smooth[row + ROUND + left], smooth[row + ROUND + right], fu), fv);
  };

  // 칸마다 겉면까지의 거리
  let wide = 0; for (const r of smooth) wide = Math.max(wide, r);
  const cell = big * 0.085, half = Math.ceil((wide + cell * 3) / cell), size = half * 2 + 1, grid = new Float32Array(size ** 3), x0 = cx - half * cell, y0 = cy - half * cell, z0 = cz - half * cell;
  for (let i = 0, zi = 0; zi < size; zi++) for (let yi = 0; yi < size; yi++) for (let xi = 0; xi < size; xi++, i++) {
    const x = (xi - half) * cell, y = (yi - half) * cell, z = (zi - half) * cell, r = Math.sqrt(x * x + y * y + z * z) || 1e-9;
    grid[i] = r - reach(x / r, y / r, z / r);
  }
  const row = size, layer = size * size;
  return {
    read(x, y, z, out) {
      const u = clamp((x - x0) / cell, 0, size - 1.001), v = clamp((y - y0) / cell, 0, size - 1.001), w = clamp((z - z0) / cell, 0, size - 1.001), i = u | 0, j = v | 0, k = w | 0, a = u - i, b = v - j, c = w - k, o = k * layer + j * row + i;
      const g000 = grid[o], g100 = grid[o + 1], g010 = grid[o + row], g110 = grid[o + row + 1], g001 = grid[o + layer], g101 = grid[o + layer + 1], g011 = grid[o + layer + row], g111 = grid[o + layer + row + 1];
      const x00 = g000 + (g100 - g000) * a, x10 = g010 + (g110 - g010) * a, x01 = g001 + (g101 - g001) * a, x11 = g011 + (g111 - g011) * a, y0_ = x00 + (x10 - x00) * b, y1_ = x01 + (x11 - x01) * b;
      out[0] = y0_ + (y1_ - y0_) * c;
      out[1] = (((g100 - g000) * (1 - b) + (g110 - g010) * b) * (1 - c) + ((g101 - g001) * (1 - b) + (g111 - g011) * b) * c) / cell;
      out[2] = ((x10 - x00) * (1 - c) + (x11 - x01) * c) / cell;
      out[3] = (y1_ - y0_) / cell;
    },
  };
}
