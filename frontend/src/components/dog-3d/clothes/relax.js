// 자세 하나에서 옷감을 고르게 편다: 몸 밖으로 밀어내고, 늘어나지 않게 붙들고, 이웃과 고르게 하는 일을 되풀이한다.
import { length3, smooth } from "./grid.js";

const PASSES = 20;
const LOOK = 4; // 가장 가까운 살은 이만큼마다 다시 찾는다. 한 번에 조금씩만 움직이므로 그 사이에는 거의 그대로다
const STRETCH = 1.04; // 옷감은 이보다 더 늘어나지 않는다
const FOLDED = [0.8, 0.45]; // 이웃과의 거리가 서 있을 때의 이 몫보다 줄면 접힌 것으로 보고 펴기 시작한다. 뒤의 값에서 다 편다
const EVEN = 0.5; // 이웃과 고르게 하는 정도
const THIN = 0.3; // 자세가 바뀌어 새로 만난 살에는 room의 이 배만큼만 떨어져 얹힌다
const TUCKED = 1.2; // 솔기 둘레의 몸판은 소매 끝보다 room의 이 배만큼은 위에 있다
const CLING = 0.3; // 몸에 붙어 있던 옷감이 몸에서 뜨면 되돌아가는 정도

/**
 * @param net 옷감의 그물, pairs = 이어진 다른 조각의 점들(net.js)
 * @param at 그물의 점이 뼈를 따라간 자리, skin = 그 자세의 살(near-skin.js)
 * @param sleeves 소매마다 { lines 솔기에서 소매 끝까지의 줄들, least 줄마다 남아야 하는 길이, axis 다리가 뻗은 쪽 }(net.js)
 * @param gap 점마다 살에서 떨어져 있어야 하는 거리, room = 그보다 더 떠 있으면 그대로 두는 거리(m)
 * @returns at에서 더 옮겨 갈 거리. 점마다 x, y, z
 */
export function relax(net, pairs, at, skin, gap, room, sleeves) {
  const N = net.ids.length,
    X = at.slice(),
    sum = new Float32Array(N * 3),
    least = new Float32Array(N),
    count = new Float32Array(N),
    under = new Int32Array(N), // 점마다 가장 가까운 살
    off = gap.slice(), // 점마다 그 살에서 떨어져 있어야 하는 거리
    { ties, lengths, open } = net;
  const touch = (pass) => {
    for (let n = 0; n < N; n++) {
      if (open[n]) continue;
      const o = n * 3;
      if (pass % LOOK === 0) {
        under[n] = skin.find(X[o], X[o + 1], X[o + 2]);
        off[n] = under[n] >= 0 && skin.met(n, under[n]) ? Math.min(gap[n], THIN * room) : gap[n];
      }
      const v = under[n];
      if (v < 0) continue;
      const push = off[n] - skin.lift(v, X[o], X[o + 1], X[o + 2]),
        go = push > 0 ? Math.min(push, room) : gap[n] < room ? push * CLING : 0;
      for (let k = 0; k < 3; k++) X[o + k] += skin.nor[v * 3 + k] * go;
    }
  };
  const hold = () => {
    for (let q = 0; q < lengths.length; q++) {
      const a = ties[q * 2] * 3,
        b = ties[q * 2 + 1] * 3,
        dx = X[b] - X[a],
        dy = X[b + 1] - X[a + 1],
        dz = X[b + 2] - X[a + 2],
        l = length3(dx, dy, dz),
        m = ((l - lengths[q] * STRETCH) / l) * 0.45;
      if (!(m > 0)) continue;
      X[a] += dx * m;
      X[a + 1] += dy * m;
      X[a + 2] += dz * m;
      X[b] -= dx * m;
      X[b + 1] -= dy * m;
      X[b + 2] -= dz * m;
    }
  };
  /** 다리가 몸 쪽으로 뻗을 때 소매가 납작하게 눌려 몸판 속으로 들어가지 않게, 솔기는 올리고 소매 끝은 내린다 */
  const slide = () => {
    for (const { lines, around, least, axis } of sleeves) {
      const along = (n) => axis[0] * X[n * 3] + axis[1] * X[n * 3 + 1] + axis[2] * X[n * 3 + 2], // 다리를 따라 내려온 거리
        move = (n, far) => {
          for (let k = 0; k < 3; k++) X[n * 3 + k] += axis[k] * far;
        },
        short = lines.map((line, j) => {
          const more = Math.max(0, least[j] - along(line.at(-1)) + along(line[0]));
          if (more) line.forEach((n, i) => move(n, more * (i / (line.length - 1) - 0.5)));
          return more;
        }),
        ends = lines.map((line) => along(line.at(-1)));
      // 솔기 둘레의 몸판도 함께 끌려간다. 서 있을 때 소매 끝보다 위에 있던 곳은 움직일 때도 위에 있다
      for (const [n, j, share, low] of around) {
        const up = Math.max(short[j] / 2, along(n) - ends[j] - Math.max(low, -TUCKED * room)) * share;
        if (up > 0) move(n, -up);
      }
    }
  };
  /** 옮긴 거리를 이웃과 고르게 한다. 접힌 곳에서는 자리 자체를 고르게 해서 편다 */
  const even = () => {
    sum.fill(0);
    least.fill(1);
    for (let q = 0; q < lengths.length; q++) {
      const a = ties[q * 2],
        b = ties[q * 2 + 1],
        p = a * 3,
        r = b * 3,
        px = X[p],
        py = X[p + 1],
        pz = X[p + 2],
        rx = X[r],
        ry = X[r + 1],
        rz = X[r + 2],
        l = Math.sqrt((rx - px) ** 2 + (ry - py) ** 2 + (rz - pz) ** 2) / lengths[q];
      if (l < least[a]) least[a] = l;
      if (l < least[b]) least[b] = l;
      sum[p] += rx;
      sum[p + 1] += ry;
      sum[p + 2] += rz;
      sum[r] += px;
      sum[r + 1] += py;
      sum[r + 2] += pz;
    }
    for (let n = 0; n < N; n++) {
      const kept = smooth(FOLDED[1], FOLDED[0], least[n]);
      for (let o = n * 3; o < n * 3 + 3; o++)
        X[o] += (sum[o] / count[n] + kept * (at[o] - calm[o]) - X[o]) * EVEN;
    }
    for (let q = 0; q < pairs.length; q += 2)
      for (let k = 0; k < 3; k++) {
        const a = pairs[q] * 3 + k,
          b = pairs[q + 1] * 3 + k,
          far = (X[a] - at[a] + X[b] - at[b]) / 2;
        X[a] = at[a] + far;
        X[b] = at[b] + far;
      }
  };
  /** 뼈를 따라간 자리에서 이웃들의 가운데. 이것과의 차이가 주름과 둥근 모양이다 */
  const calm = new Float32Array(N * 3);
  for (let q = 0; q < lengths.length; q++) {
    const [a, b] = [ties[q * 2], ties[q * 2 + 1]];
    for (let k = 0; k < 3; k++) {
      calm[a * 3 + k] += at[b * 3 + k];
      calm[b * 3 + k] += at[a * 3 + k];
    }
    count[a]++;
    count[b]++;
  }
  for (let n = 0; n < N; n++) for (let k = 0; k < 3; k++) calm[n * 3 + k] /= count[n];
  for (let pass = 0; pass < PASSES; pass++) {
    touch(pass);
    hold();
    slide();
    even();
    slide();
    even();
    slide();
  }
  touch(0);
  even();
  slide();
  return X.map((v, o) => v - at[o]);
}
