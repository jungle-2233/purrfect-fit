// 작은 옷이 몸을 조이는 모습. 옷 밑의 살과 털은 눌려 들어가고, 눌린 만큼 옷 가장자리 바로 밖이 볼록하게 밀려 나온다.
import { blur, clamp, COLS, length3, mix, smooth } from "./grid.js";
import { makeNearSkin, skinNormals } from "./near-skin.js";

const MOST = 0.015; // 살이 눌려 들어가는 깊이의 한도(m)
const STRETCH = 1.02; // 옷감이 늘어나 주는 정도. 그래도 모자라면 살이 눌린다
const SWELL = 0.75; // 눌린 깊이의 이 배만큼 가장자리 밖이 부푼다
const SPINE = 0.55; // 등뼈가 있는 등 가운데는 옆보다 덜 눌린다
const LOOSE = /^(head|jaw|ear|tail|shin|hmeta|hpaw|fmeta|fpaw)/; // 몸통과 따로 움직여 눌리지 않는 뼈
/** 화면으로 보내는 값(-127~127)이 나타내는 가장 큰 거리(m). dog.js의 PRESS와 같다 */
export const PRESS = 0.024;
/** 옷 가장자리에서 이만큼(m) 떨어진 살까지 부푼다 */
export const REACH = 0.065;
const STEEP = 2; // 화면으로 보내는 기울기의 한도. dog.js의 SKIN_VERT와 같다
const STEP = 0.003; // 기울기를 재는 간격(m)
const CELL = 0.006; // 털 밑의 살을 찾는 칸의 크기(m)

/** 줄마다 살이 눌려 들어가는 깊이(m). wants = 옷의 둘레, bare = 털을 다 눌렀을 때의 몸 둘레 */
export function dents(wants, bare, scale) {
  const deep = wants.map((want, i) => clamp((bare[i] - want * STRETCH) / (2 * Math.PI), 0, MOST * scale));
  return blur(deep, wants.length, 1, 4, 0);
}

/** 눌리는 깊이 가운데 칸의 몫. share = 등 가운데 0 ~ 배 가운데 1 */
export const softness = (share) => mix(SPINE, 1, smooth(0.08, 0.4, share));

/**
 * 눌린 몸을 만든다.
 * @param cloth deep = 줄마다 눌리는 깊이, share, rows, sAt = 점마다 몸의 자리, hole = 앞다리 구멍까지의 거리(음수면 구멍 안. 소매가 있으면 null), top = 옷의 목 끝 자리 s,
 *   legged = 밑단의 칸 c에 바지가 이어져 있는지(올인원)
 * @returns 살이 옮겨진 몸. pushHair = 털도 함께 옮기는 함수,
 *   marks = 살의 점마다 [옮긴 거리, 살이 기운 정도 x, y, z](-127~127)
 */
export function squeeze(body, { deep, share, rows, sAt, hole, top, legged = () => false }) {
  if (Math.max(...deep) < 0.0003) return body;
  const n = body.R.length / COLS,
    S = body.scale,
    grid = new Float32Array(body.R.length),
    /** 가장자리에서 밖으로 d만큼 떨어진 곳 */
    outside = (d, much) =>
      much *
      (SWELL * smooth(0, 0.022, d / S) * (1 - smooth(0.024, REACH, d / S)) -
        (1 - smooth(-0.004, 0.012, d / S)));
  for (let c = 0; c < COLS; c++) {
    let i = rows - 1;
    for (let k = 0; k < n; k++) {
      const s = (k / (n - 1)) * body.total;
      while (i > 0 && sAt[i * COLS + c] < s) i--;
      const e = i * COLS + c,
        much = deep[i] * softness(share(c)),
        below = sAt[(rows - 1) * COLS + c] - s,
        d = Math.max(legged(c) ? -1 : below, s - top, hole ? -hole[e] : -1);
      // 바지가 이어진 밑단은 밖으로 부풀지 않고 눌린 채로 서서히 풀린다
      grid[k * COLS + c] = d > 0 ? outside(d, much) : -much * (1 - smooth(0, REACH, below / S));
    }
  }
  const press = blur(grid, n, COLS, 0.7, 1.2),
    loose = body.dog.meta.bones.map((b) => LOOSE.test(b.name)),
    { bone, wgt, nor } = body.dog.skin,
    pos = body.pos.slice(),
    marks = new Int8Array((pos.length / 3) * 4),
    ways = skinNormals(body.dog.skin),
    under = makeNearSkin(body.pos, ways, Array.from({ length: pos.length / 3 }, (_, v) => v), CELL),
    dent = (x, y, z) => {
      const at = body.polar(x, y, z);
      return body.read(press, at[0], at[1]);
    };
  /** 옷에 눌리는 살인지. 몸통에서 떨어져 있거나 따로 움직이는 살이면 0에 가깝다 */
  const partOf = (p, bones, wgts, o) => {
    const at = body.polar(p[0], p[1], p[2]),
      s = at[0],
      c = at[1],
      r = at[2];
    if (s <= 0 || s >= body.total) return 0;
    const w0 = wgts[o],
      w1 = wgts[o + 1],
      free =
        (loose[bones[o]] ? w0 : 0) +
        (loose[bones[o + 1]] ? w1 : 0) +
        (loose[bones[o + 2]] ? 255 - w0 - w1 : 0);
    return (1 - smooth(0.008, 0.03, (r - body.read(body.R, s, c)) / S)) * (1 - free / 255);
  };
  /**
   * 털의 뿌리 p를 옮기고, 털의 점들 P(뿌리에서 잰 자리)를 부푼 살을 따라 굽힌다. n = 털이 빛을 받는 방향
   * dog.js는 뿌리를 n으로 옮기지만 n은 살이 옮겨 가는 방향과 15도쯤 다르다. 그만큼 어긋난 짧은 털은 살에 묻히므로 점들을 살 쪽으로 되돌린다
   * @returns 옮긴 거리(-127~127). dog.js가 털의 뿌리를 이만큼 옮긴다
   */
  const pushHair = (p, P, n, bones, wgts, o) => {
    const part = partOf(p, bones, wgts, o);
    if (part < 0.01) return 0;
    const go = dent(p[0], p[1], p[2]),
      mark = whole((go * part) / (PRESS * S)),
      far = (mark * PRESS * S) / 127,
      v = under.find(p[0], p[1], p[2]) * 3,
      [ux, uy, uz] = v < 0 ? n : [ways[v], ways[v + 1], ways[v + 2]], // 뿌리 밑의 살이 옮겨 가는 방향
      dx = (ux - n[0]) * far,
      dy = (uy - n[1]) * far,
      dz = (uz - n[2]) * far;
    let [wasX, wasY, wasZ] = P,
      nowX = (P[0] += dx),
      nowY = (P[1] += dy),
      nowZ = (P[2] += dz);
    for (let k = 3; k < P.length; k += 3) {
      const x = P[k],
        y = P[k + 1],
        z = P[k + 2],
        up = (dent(p[0] + x, p[1] + y, p[2] + z) - go) * part,
        toX = x + dx + ux * up - nowX,
        toY = y + dy + uy * up - nowY,
        toZ = z + dz + uz * up - nowZ,
        same = length3(x - wasX, y - wasY, z - wasZ) / (length3(toX, toY, toZ) || 1); // 털의 길이는 그대로다
      wasX = x;
      wasY = y;
      wasZ = z;
      nowX = P[k] = nowX + toX * same;
      nowY = P[k + 1] = nowY + toY * same;
      nowZ = P[k + 2] = nowZ + toZ * same;
    }
    for (let a = 0; a < 3; a++) p[a] += n[a] * far;
    return mark;
  };
  for (let v = 0; v < pos.length / 3; v++) {
    const o = v * 4,
      p = pos.subarray(v * 3, v * 3 + 3),
      part = partOf(p, bone, wgt, o);
    if (part < 0.01) continue;
    const go = dent(...p),
      l = Math.hypot(nor[o], nor[o + 1], nor[o + 2]) || 1,
      n = [nor[o] / l, nor[o + 1] / l, nor[o + 2] / l],
      up = [0, 1, 2].map((a) => (dent(...p.map((q, k) => q + (k === a ? STEP : 0))) - go) / STEP),
      along = up[0] * n[0] + up[1] * n[1] + up[2] * n[2];
    marks[o] = whole((go * part) / (PRESS * S));
    for (let a = 0; a < 3; a++) {
      marks[o + a + 1] = whole(((up[a] - n[a] * along) * part) / STEEP);
      p[a] += (n[a] * marks[o] * PRESS * S) / 127;
    }
  }
  return { ...body, pos, pushHair, marks };
}

const whole = (v) => Math.round(clamp(v, -1, 1) * 127);
