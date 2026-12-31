// 처음 받은 털 사이에 털을 더 심어 끝 단계의 수까지 늘린다. 큰 파일을 더 받지 않고도 기기가 버티는 만큼 풍성하게 그리려고 쓴다.
// 자리는 살의 면 위에서 고르게 고르고, 모양은 그 옆에 난 털을 살의 방향에 맞춰 돌려서 따라 한다.
const CELL = 0.005; // 이웃 털을 찾는 거리(m). 처음 받은 털 7만 올은 3mm 안에 일곱 올쯤 나 있다
const NEAR = 12; // 면마다 찾아 두는 이웃 털의 수. 색과 그늘은 이만큼을 섞어 쓴다
const LIKE = 4; // 이 가운데 가까운 몇 올에서 하나를 골라 모양을 따라 한다. 멀리서 고르면 뭉친 가닥이 풀린다
const SAME_SIDE = 0.6; // 살의 방향이 이보다 비슷해야 이웃으로 본다. 귀의 앞뒤나 두 다리 사이가 섞이지 않게 한다
const HANG = [0.015, 0.035]; // 털이 이보다 길어지면(m) 살의 방향보다 중력을 따라 늘어지므로 돌리지 않는다
const SMOOTH = 4; // 털이 얼마나 촘촘한지를 옆 점과 섞는 횟수
const SLICE_MS = 6; // 한 번에 이만큼만 계산하고 화면에 차례를 넘긴다
const EYE_FAR = 0.07; // 눈에서 이보다 먼 자리(m)에 난 털은 눈앞에 닿지 않는다
const EYE_CLEAR = 0.8; // 눈알 반지름의 이만큼 안쪽을 지나면 눈을 가린 것으로 본다
const HASH = 1 << 17;

/** 늘 같은 순서로 나오는 0~1의 수. 다시 열어도 같은 자리에 심는다. */
function dice(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 오래 걸리는 계산을 잘게 나눈다. 돌려준 함수를 자주 부르면 SLICE_MS마다 한 번씩 화면이 먼저 그려진다. */
function createTurns(signal) {
  let from = performance.now();
  return async () => {
    if (performance.now() - from < SLICE_MS) return;
    await new Promise((next) => { setTimeout(next); });
    signal?.throwIfAborted();
    from = performance.now();
  };
}

/** 점을 CELL 크기의 칸에 나눠 담고, 어느 자리에서 가까운 점들을 훑는 함수를 돌려준다. */
function createGrid(pos) {
  const n = pos.length / 3;
  const at = (v) => Math.floor(v / CELL);
  const slot = (x, y, z) => (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) & (HASH - 1);
  const start = new Int32Array(HASH + 1);
  const key = new Int32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    key[i] = slot(at(pos[p]), at(pos[p + 1]), at(pos[p + 2]));
    start[key[i] + 1]++;
  }
  for (let h = 0; h < HASH; h++) start[h + 1] += start[h];
  const filled = start.slice();
  const members = new Int32Array(n);
  for (let i = 0; i < n; i++) members[filled[key[i]]++] = i;
  return (x, y, z, visit) => {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const [cx, cy, cz] = [at(x) + dx, at(y) + dy, at(z) + dz];
          const h = slot(cx, cy, cz);
          for (let m = start[h]; m < start[h + 1]; m++) {
            const j = members[m];
            // 번호가 우연히 같은 먼 칸의 점은 건너뛴다. 섞이면 귀에 난 털이 다리뼈를 따라 움직인다
            if (at(pos[j * 3]) !== cx || at(pos[j * 3 + 1]) !== cy || at(pos[j * 3 + 2]) !== cz) continue;
            visit(j, (pos[j * 3] - x) ** 2 + (pos[j * 3 + 1] - y) ** 2 + (pos[j * 3 + 2] - z) ** 2);
          }
        }
  };
}

/** 털마다 가장 가까운 살의 점 번호. 가까운 곳에 없으면 -1 */
async function findSkin(pos, skinPos, turn) {
  const search = createGrid(skinPos);
  const out = new Int32Array(pos.length / 3);
  for (let i = 0, p = 0; i < out.length; i++, p += 3) {
    let best = -1;
    let least = Infinity;
    search(pos[p], pos[p + 1], pos[p + 2], (j, d) => {
      if (d < least) [best, least] = [j, d];
    });
    out[i] = best;
    if (i % 512 === 0) await turn();
  }
  return out;
}

/** 살의 면마다 새 털을 몇 올 심을지 정한다. 처음 받은 털이 촘촘한 곳에 많이 심고, 눈·코·입안처럼 털이 없던 곳에는 심지 않는다. */
function shareOut(skin, owner, count, random) {
  const { pos, idx } = skin;
  const n = pos.length / 3;
  const faces = idx.length / 3;
  let hairs = new Float32Array(n);
  for (const v of owner) if (v >= 0) hairs[v]++;
  const area = new Float32Array(faces);
  let room = new Float32Array(n);
  for (let f = 0; f < faces; f++) {
    const [a, b, c] = [idx[f * 3] * 3, idx[f * 3 + 1] * 3, idx[f * 3 + 2] * 3];
    const [ux, uy, uz] = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]];
    const [vx, vy, vz] = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    area[f] = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    for (let k = 0; k < 3; k++) room[idx[f * 3 + k]] += area[f] / 3;
  }
  const spread = (from) => {
    const to = from.slice();
    for (let e = 0; e < idx.length; e++) to[idx[e]] += from[idx[e - (e % 3) + ((e + 1) % 3)]] / 6;
    return to;
  };
  let hairy = null;
  for (let s = 0; s < SMOOTH; s++) {
    [hairs, room] = [spread(hairs), spread(room)];
    hairy ??= hairs.slice();
  }
  const each = new Float64Array(faces);
  let sum = 0;
  for (let f = 0; f < faces; f++) {
    let dense = 0;
    for (let k = 0; k < 3; k++) {
      const v = idx[f * 3 + k];
      if (hairy[v] > 0) dense += hairs[v] / room[v];
      else dense = -Infinity;
    }
    each[f] = dense > 0 ? area[f] * dense : 0; // 넓이가 0인 면에 -Infinity를 곱하면 NaN이 되어 새 털을 하나도 못 심는다
    sum += each[f];
  }
  let due = random();
  return each.map((weight) => {
    due += (weight / sum) * count;
    const whole = Math.floor(due);
    due -= whole;
    return whole;
  });
}

/** 한 자리에서 같은 쪽에 난 가까운 털을 NEAR개까지 가까운 순서로 찾는다. */
function findNear(search, up, at, face) {
  const near = [];
  const far = [];
  search(at[0], at[1], at[2], (j, d) => {
    if (near.length === NEAR && d >= far[NEAR - 1]) return;
    if (up[j * 3] * face[0] + up[j * 3 + 1] * face[1] + up[j * 3 + 2] * face[2] < SAME_SIDE) return;
    let k = Math.min(near.length, NEAR - 1);
    for (; k > 0 && far[k - 1] > d; k--) [far[k], near[k]] = [far[k - 1], near[k - 1]];
    [far[k], near[k]] = [d, j];
  });
  return near;
}

/** 방향을 길이 1로 맞춘다. */
function straighten(v, o = 0) {
  const l = Math.sqrt(v[o] ** 2 + v[o + 1] ** 2 + v[o + 2] ** 2) || 1;
  for (let k = 0; k < 3; k++) v[o + k] /= l;
}

/**
 * 눈앞을 가로지르는 털인지 알려 주는 함수를 돌려준다. 새 털은 옆 털의 모양을 따라 하므로, 눈 둘레에서는 눈알 위로 넘어갈 수 있다.
 * @param eye 두 눈의 점 자리(dog.bin의 EyeP). 없으면 늘 아니라고 한다
 */
function createEyeGuard(eye) {
  const balls = [-1, 1].map((side) => {
    const at = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < (eye?.length ?? 0); i += 3)
      if (eye[i] * side > 0) {
        for (let k = 0; k < 3; k++) at[k] += eye[i + k];
        n++;
      }
    for (let k = 0; k < 3; k++) at[k] /= n || 1;
    let r = 0;
    for (let i = 0; i < (eye?.length ?? 0); i += 3) if (eye[i] * side > 0) r = Math.max(r, Math.hypot(eye[i] - at[0], eye[i + 1] - at[1], eye[i + 2] - at[2]));
    // 앞에서, 눈길 쪽에서, 옆에서 보는 방향
    return { at, r, ways: [[0, 0, 1], [side * 0.5, 0, 0.87], [side * 0.87, 0, 0.5]] };
  });
  return (from, path, scale, K) =>
    balls.some(({ at, r, ways }) => {
      if (!r || Math.hypot(from[0] - at[0], from[1] - at[1], from[2] - at[2]) > EYE_FAR) return false;
      for (let k = 1; k < 2 * K - 1; k++) {
        // 털의 점과, 점과 점 사이의 가운데
        const [a, b] = [(k >> 1) * 3, ((k + 1) >> 1) * 3];
        const [x, y, z] = [0, 1, 2].map((c) => from[c] + ((path[a + c] + path[b + c]) / 2) * scale - at[c]);
        const back = x * x + y * y + z * z;
        for (const [wx, wy, wz] of ways) {
          const out = x * wx + y * wy + z * wz;
          if (out > 0 && back - out * out < (r * EYE_CLEAR) ** 2) return true;
        }
      }
      return false;
    });
}

/**
 * @param fur 처음 받은 털 { n, root, pts, col, bone, wgt, nor }. dog.bin과 같은 형식이다
 * @param skin 살 { pos, nor, idx }. dog.bin의 sPos, sNor, sIdx
 * @param meta dog.bin의 meta. 털 수를 meta.full까지 늘린다
 * @param reach 털 길이의 단위(m). root의 네 번째 값 65535가 이 길이다
 * @param eye 두 눈의 점 자리. dog.bin의 EyeP
 * @param seed 이 수가 같으면 늘 같은 자리에 심는다
 * @param turn 이따금 불러 화면에 차례를 넘기는 함수
 * @returns 앞부분은 fur와 같고 뒤에 새 털이 붙은 자료. like = 새 털마다 모양을 따라 한 털의 번호
 */
export async function growFur(fur, skin, { full, lo, size, K }, reach, signal, eye, { seed = 1, turn = createTurns(signal) } = {}) {
  const { n } = fur;
  const random = dice(seed);
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) pos[i] = (fur.root[Math.floor(i / 3) * 4 + (i % 3)] / 65535) * size[i % 3] + lo[i % 3];
  const owner = await findSkin(pos, skin.pos, turn);
  const up = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const [from, o] = owner[i] < 0 ? [fur.nor, i * 4] : [skin.nor, owner[i] * 4];
    for (let k = 0; k < 3; k++) up[i * 3 + k] = from[o + k];
    straighten(up, i * 3);
  }
  const count = shareOut(skin, owner, full - n, random);
  await turn();

  const parts = ["col", "bone", "wgt", "nor", "root", "pts"].map((k) => {
    const all = new fur[k].constructor((fur[k].length / n) * full);
    all.set(fur[k]);
    return [k, all, fur[k].length / n];
  });
  const grown = Object.fromEntries(parts);
  const { root, col, nor, pts } = grown;
  const like = new Uint32Array(full - n); // 새 털마다 따라 한 털의 번호. 옷에 닿는 자리를 볼 때 쓴다(clothes/hair-moves.js)
  // 단계마다 앞에서부터 잘라 그리므로, 면의 순서대로 심되 자리는 섞어 둔다
  const order = Int32Array.from({ length: full - n }, (_, i) => n + i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  // 털마다 되풀이하는 계산이라 배열을 새로 만들지 않고 이 자리에 덮어쓴다
  const at = new Float64Array(3); // 새 털이 날 자리
  const face = new Float64Array(3); // 그 자리의 살 방향
  const path = new Float64Array(K * 3); // 뿌리에서 끝까지 이은 점

  /** 살의 점 셋을 share만큼 섞어 at과 face를 정한다. */
  function stand(corner, share) {
    at.fill(0);
    face.fill(0);
    for (let c = 0; c < 3; c++)
      for (let k = 0; k < 3; k++) {
        at[k] += skin.pos[corner[c] * 3 + k] * share[c];
        face[k] += skin.nor[corner[c] * 4 + k] * share[c];
      }
    straighten(face);
  }

  /** 털 i를 parent와 같은 모양으로 심는다. up[parent]에서 face로 살의 방향이 바뀐 만큼 돌린다. 가장 긴 폭을 돌려준다. */
  function bend(i, parent, shade) {
    const o = parent * 3;
    const long = Math.min(1, Math.max(0, ((root[parent * 4 + 3] / 65535) * reach - HANG[0]) / (HANG[1] - HANG[0])));
    for (let k = 0; k < 3; k++) face[k] += (up[o + k] - face[k]) * long;
    straighten(face);
    const rx = up[o + 1] * face[2] - up[o + 2] * face[1];
    const ry = up[o + 2] * face[0] - up[o] * face[2];
    const rz = up[o] * face[1] - up[o + 1] * face[0];
    const h = 1 / (1 + up[o] * face[0] + up[o + 1] * face[1] + up[o + 2] * face[2]);
    let most = 0;
    for (let k = 0; k < K; k++) {
      const bits = pts[parent * K + k];
      const x = (bits & 511) / 255 - 1;
      const y = ((bits >>> 9) & 511) / 255 - 1;
      const z = ((bits >>> 18) & 511) / 255 - 1;
      const cx = ry * z - rz * y;
      const cy = rz * x - rx * z;
      const cz = rx * y - ry * x;
      path[k * 3] = x + cx + h * (ry * cz - rz * cy);
      path[k * 3 + 1] = y + cy + h * (rz * cx - rx * cz);
      path[k * 3 + 2] = z + cz + h * (rx * cy - ry * cx);
      most = Math.max(most, Math.abs(path[k * 3]), Math.abs(path[k * 3 + 1]), Math.abs(path[k * 3 + 2]));
    }
    const scale = 255 / (most || 1);
    for (let k = 0; k < K; k++) {
      const x = Math.round(path[k * 3] * scale + 255);
      const y = Math.round(path[k * 3 + 1] * scale + 255);
      const z = Math.round(path[k * 3 + 2] * scale + 255);
      pts[i * K + k] = (x | (y << 9) | (z << 18) | (Math.min(31, shade[k] + random()) << 27)) >>> 0;
    }
    return most;
  }

  const search = createGrid(pos);
  const hides = createEyeGuard(eye);
  const share = new Float64Array(3);
  let made = 0;
  for (let f = 0; f < count.length; f++) {
    if (!count[f]) continue;
    const corner = skin.idx.subarray(f * 3, f * 3 + 3);
    stand(corner, share.fill(1 / 3));
    const near = findNear(search, up, at, face);
    if (!near.length) continue;
    const mean = (value) => near.reduce((sum, j) => sum + value(j), 0) / near.length;
    const tone = [0, 1, 2].map((k) => mean((j) => col[j * 4 + k]));
    const sun = mean((j) => nor[j * 4 + 3]);
    const shade = Array.from({ length: K }, (_, k) => mean((j) => pts[j * K + k] >>> 27));
    for (let c = 0; c < count[f]; c++) {
      const i = order[made++];
      const parent = near[Math.floor(random() * Math.min(LIKE, near.length))];
      const v = random();
      const w = random();
      share[1] = v + w > 1 ? 1 - v : v;
      share[2] = v + w > 1 ? 1 - w : w;
      share[0] = 1 - share[1] - share[2];
      stand(corner, share);
      like[i - n] = parent;
      for (const [, all, each] of parts) all.copyWithin(i * each, parent * each, (parent + 1) * each);
      const o = i * 4;
      const long = root[o + 3];
      const most = bend(i, parent, shade);
      let trim = 0.85 + 0.2 * random();
      // 눈을 가릴 털은 짧게 줄여 본다. 비워 두면 눈 둘레에 맨살이 보인다
      let hidden = hides(at, path, (long / 65535) * reach * trim, K);
      for (let k = 0; hidden && k < 3; k++) {
        trim *= 0.5;
        hidden = hides(at, path, (long / 65535) * reach * trim, K);
      }
      if (hidden) {
        // 줄여도 가리면 새로 심지 않고 옆 털에 겹쳐 둔다
        for (const [, all, each] of parts) all.copyWithin(i * each, parent * each, (parent + 1) * each);
        continue;
      }
      root[o + 3] = Math.min(65535, long * most * trim);
      nor[o + 3] = sun;
      const bright = 0.94 + 0.12 * random();
      for (let k = 0; k < 3; k++) {
        root[o + k] = Math.round(((at[k] - lo[k]) / size[k]) * 65535);
        col[o + k] = Math.min(255, tone[k] * bright);
      }
    }
    await turn();
  }
  // 이웃을 못 찾아 비운 자리는 처음 받은 털로 채운다
  for (; made < order.length; made++) {
    const parent = made % n;
    like[order[made] - n] = parent;
    for (const [, all, each] of parts) all.copyWithin(order[made] * each, parent * each, (parent + 1) * each);
  }
  return { ...grown, like, n: full };
}

/**
 * 털을 upTo올까지 늘린다. 이미 더 심어 둔 털이면 그 뒤에 이어 심는다.
 * 이어 심을 때도 처음 받은 털(meta.strands)만 보고 심는다. 새로 심은 털을 또 따라 하면 심을수록 짧아진다.
 * @param whole 지금까지의 털
 * @param dog { skin, meta, reach, eye }. growFur의 값들
 */
export async function growTo(whole, upTo, { skin, meta, reach, eye }, signal, turn) {
  const more = upTo - whole.n;
  const each = (k) => whole[k].length / whole.n;
  const parts = ["root", "pts", "col", "bone", "wgt", "nor"];
  const first = { n: meta.strands, ...Object.fromEntries(parts.map((k) => [k, whole[k].subarray(0, meta.strands * each(k))])) };
  const grown = await growFur(first, skin, { ...meta, full: first.n + more }, reach, signal, eye, { seed: 1 + whole.n - first.n, turn });
  if (whole.n === first.n) return grown;
  const join = (old, added) => {
    const all = new old.constructor(old.length + added.length);
    all.set(old);
    all.set(added, old.length);
    return all;
  };
  return {
    n: upTo,
    like: join(whole.like, grown.like),
    ...Object.fromEntries(parts.map((k) => [k, join(whole[k], grown[k].subarray(first[k].length))])),
  };
}
