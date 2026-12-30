// 옷에 덮인 살을 찾는다.
import { rimDistance } from "./cloth-grid.js";
import { NEAR } from "./hair-moves.js";

const CELL = 0.008; // 표의 칸 크기(m)
const NEXT = 0.022; // 하네스는 바로 밑의 살만 가린다(m). 마주 보는 앞다리 안쪽까지 덮인 것으로 보면 그 털이 지워진다
const HERE = [0];
export const FREE = /^(head|jaw|ear|tail)/; // 옷과 따로 움직이는 곳
/** 뼈마다 옷과 따로 움직이는지. 머리에 쓴 모자는 머리와 함께 움직인다 */
export const freeOf = (body) => body.dog.meta.bones.map((b) => FREE.test(b.name) && !(body.hooded && /^(head|jaw)/.test(b.name)));
/** 가장자리에서 깊이 들어가 안 보이는지. 옷이 떠 있을수록 틈으로 더 깊은 곳까지 보인다 */
export const deep = (rim, gap) => rim > 0.012 + 2 * Math.max(gap, 0);

/**
 * 살의 점마다 옷에 덮였는지 본다.
 * @returns under: 점마다 0 = 안 덮임, 1 = 가장자리 가까이 덮임, 2 = 깊이 덮여 안 보임. at(x, y, z): 그 둘레 살이 덮인 정도
 */
export function coverSkin(body, grid, rims) {
  const { pos } = body,
    { nor, bone, wgt } = body.dog.skin,
    far = (body.slim ? NEXT : 0.09) * body.scale,
    n = pos.length / 3,
    under = new Uint8Array(n),
    free = freeOf(body),
    ears = body.dog.meta.bones.map((b) => Boolean(body.hooded) && b.name.startsWith("ear")), // 쓴 모자 안에 들어간 귀
    lo = grid.lo.map((v) => v - 0.03),
    size = grid.hi.map((v, k) => Math.ceil((v + 0.03 - lo[k]) / CELL) + 2),
    cells = size[0] * size[1] * size[2],
    weight = new Float32Array(cells),
    sums = [0, 1, 2].map(() => new Float32Array(cells)); // 덮임, 옷까지의 거리, 가장자리까지의 거리
  for (let v = 0; v < n; v++) {
    const o = v * 3,
      [x, y, z] = [pos[o], pos[o + 1], pos[o + 2]],
      gx = (x - lo[0]) / CELL,
      gy = (y - lo[1]) / CELL,
      gz = (z - lo[2]) / CELL;
    if (ears[bone[v * 4]] && wgt[v * 4] > 127) {
      under[v] = 2;
      continue;
    }
    if (gx < 0 || gy < 0 || gz < 0 || gx > size[0] - 2 || gy > size[1] - 2 || gz > size[2] - 2) continue;
    let loose = 0;
    for (let k = 0; k < 3; k++) {
      const w = k < 2 ? wgt[v * 4 + k] : 255 - wgt[v * 4] - wgt[v * 4 + 1];
      if (free[bone[v * 4 + k]]) loose += w;
    }
    if (loose > 127) continue;
    const l = Math.hypot(nor[v * 4], nor[v * 4 + 1], nor[v * 4 + 2]) || 1,
      a = nor[v * 4] / l,
      b = nor[v * 4 + 1] / l,
      c = nor[v * 4 + 2] / l;
    let covered = 0,
      gap = 0,
      rim = 0;
    for (let d = -0.0005; d < far; d += CELL) {
      const t = grid.cross(
        x + a * d,
        y + b * d,
        z + c * d,
        x + a * (d + CELL),
        y + b * (d + CELL),
        z + c * (d + CELL),
      );
      if (t < 0) continue;
      if (grid.hit.out) {
        covered = 1;
        gap = d + t * CELL;
        rim = grid.hit.rim;
      }
      break;
    }
    if (body.marks?.[v * 4] > 0) {
      // 작은 옷의 가장자리 밖으로 밀려 나온 살은 옷보다 높아도 덮인 것이 아니다
      covered = 0;
      rim = rimDistance(rims, x, y, z);
    } else if (!covered) {
      // 살이 옷보다 조금 튀어나온 곳: 바로 밑에 옷이 있으면 덮인 것으로 본다
      const t = grid.cross(x, y, z, x - a * 0.01, y - b * 0.01, z - c * 0.01);
      if (t >= 0 && !grid.hit.out) {
        covered = 1;
        gap = -0.01 * t;
        rim = grid.hit.rim;
      } else rim = rimDistance(rims, x, y, z);
    }
    under[v] = covered ? (deep(rim, gap) && rim > NEAR * body.scale ? 2 : 1) : 0; // 가장자리 가까운 살은 고개를 숙이면 드러난다
    const [i, j, k] = [gx | 0, gy | 0, gz | 0];
    for (let q = 0; q < 8; q++) {
      const w = (q & 1 ? gx - i : 1 - gx + i) * (q & 2 ? gy - j : 1 - gy + j) * (q & 4 ? gz - k : 1 - gz + k),
        e = ((i + (q & 1)) * size[1] + j + ((q >> 1) & 1)) * size[2] + k + (q >> 2);
      weight[e] += w;
      sums[0][e] += w * covered;
      sums[1][e] += w * gap;
      sums[2][e] += w * rim;
    }
  }
  const found = { covered: 0, gap: 0, rim: 1 },
    [row, layer] = [size[2], size[1] * size[2]],
    beside = [1, -1, row, -row, layer, -layer];
  function at(x, y, z) {
    const i = Math.round((x - lo[0]) / CELL),
      j = Math.round((y - lo[1]) / CELL),
      k = Math.round((z - lo[2]) / CELL),
      e = (i * size[1] + j) * size[2] + k,
      inside = i > 0 && j > 0 && k > 0 && i < size[0] - 1 && j < size[1] - 1 && k < size[2] - 1;
    let [w, covered, gap, rim] = [0, 0, 0, 0];
    // 살의 점이 성긴 곳은 칸이 비어 있을 수 있다. 그러면 둘레의 칸을 본다
    if (inside)
      for (const o of weight[e] ? HERE : beside) {
        w += weight[e + o];
        covered += sums[0][e + o];
        gap += sums[1][e + o];
        rim += sums[2][e + o];
      }
    found.covered = w ? covered / w : 0;
    found.gap = covered ? gap / covered : 0;
    found.rim = w ? rim / w : 1;
    return found;
  }
  return { under, at };
}
