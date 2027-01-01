// 움직일 때의 옷 모양을 셈하는 그물. 옷감의 점을 듬성하게 골라 잇고, 나머지 점은 둘레의 그물을 따라간다.
import { smooth } from "./grid.js";
import { nearest } from "./nearest.js";

const STEP = 2; // 옷감의 줄과 칸을 이만큼씩 건너뛰며 셈한다
const LEAST = 0.7; // 다리를 뻗어도 소매는 서 있을 때 길이의 이만큼은 남는다
const PULLED = 0.03; // 솔기가 다리를 따라 오르내릴 때 함께 끌려가는 둘레의 몸판(m)
const SEWN = 0.006; // 서 있을 때 이보다 가까운 다른 조각은 이어져 있다(m)

/** 옷감의 점을 듬성하게(step칸마다 하나씩) 골라 그물을 만든다. nets = 옷감인 조각들의 { first 첫 점, cols, rows, seam 앞 조각에 박은 줄 수 } */
export function makeNet(sewn, nets, step = STEP) {
  const ids = [],
    ties = [],
    grids = nets.map(({ first, cols, rows, seam, limb }) => {
      const pick = (n) => {
          const list = [];
          for (let k = 0; k < n - 1; k += step) list.push(k);
          return [...list, n - 1];
        },
        [is, js] = [pick(rows), pick(cols)],
        start = ids.length;
      for (const i of is) for (const j of js) ids.push(first + i * cols + j);
      for (let i = 0; i < is.length; i++)
        for (let j = 0; j < js.length; j++) {
          const n = start + i * js.length + j;
          if (j) ties.push([n - 1, n]);
          if (i) ties.push([n - js.length, n]);
        }
      return { first, cols, rows, seam, limb, start, is, js };
    });
  const pos = new Float32Array(ids.length * 3);
  ids.forEach((v, n) => pos.set(sewn.pos.subarray(v * 3, v * 3 + 3), n * 3));
  const far = (a, b) =>
    Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
  return {
    step,
    ids,
    grids,
    pos,
    ties: Uint32Array.from(ties.flat()),
    lengths: Float32Array.from(ties, ([a, b]) => far(a, b)),
    // 앞다리 구멍 안쪽은 옷감이 없는 곳이라 살과 견주지 않는다
    open: Uint8Array.from(ids, (v) => (sewn.edge[v * 2 + 1] < -0.001 ? 1 : 0)),
  };
}

/** 소매마다 솔기에서 소매 끝까지 내려가는 줄들. around = 솔기 둘레의 몸판 [점, 가까운 줄, 끌려가는 정도, 서 있을 때 소매 끝보다 내려온 거리], least = 다리가 몸 쪽으로 뻗어도 솔기와 소매 끝이 다리를 따라 이만큼은 떨어져 있다(m) */
export function sleeveLines({ grids, pos }) {
  return [1, -1].flatMap((side) => {
    const own = grids.filter((g) => g.limb === side);
    if (!own.length) return [];
    const lines = own[0].js.map((_, j) =>
      own.flatMap(({ start, is, js }) => is.map((_, i) => start + i * js.length + j)),
    );
    const find = nearest(
        pos,
        lines.map((line) => line[0]),
      ),
      column = new Map(lines.map((line, j) => [line[0], j])),
      around = [];
    for (let n = 0; n < own[0].start; n++) {
      const [[d, at]] = find(pos.subarray(n * 3, n * 3 + 3), 1),
        share = 1 - smooth(0, PULLED, Math.sqrt(d)),
        j = column.get(at);
      if (share > 0) around.push([n, j, share, pos[lines[j].at(-1) * 3 + 1] - pos[n * 3 + 1]]);
    }
    return [
      {
        side,
        lines,
        around,
        least: lines.map((line) => (pos[line[0] * 3 + 1] - pos[line.at(-1) * 3 + 1]) * LEAST),
      },
    ];
  });
}

/** 서 있을 때 자리가 똑같은 옷감의 점들. 옆솔기나 밑단 띠처럼 조각이 나뉘는 곳이다. 같이 움직여야 금이 가지 않는다 */
export function samePlaces(pos, nets) {
  const places = new Map();
  for (const { first, cols, rows } of nets)
    for (let v = first; v < first + cols * rows; v++) {
      const key = [0, 1, 2].map((k) => Math.round(pos[v * 3 + k] * 1e5)).join();
      if (places.has(key)) places.get(key).push(v);
      else places.set(key, [v]);
    }
  return [...places.values()].filter((same) => same.length > 1);
}

/** 서 있을 때 붙어 있던 다른 조각의 점들을 짝짓는다 */
export function sewnPairs({ pos, grids, ids }) {
  const cells = new Map(),
    key = (x, y, z) => `${Math.floor(x / SEWN)},${Math.floor(y / SEWN)},${Math.floor(z / SEWN)}`,
    part = new Uint8Array(ids.length),
    pairs = [];
  grids.forEach(({ start }, g) => part.fill(g, start));
  for (let n = 0; n < ids.length; n++) {
    const k = key(pos[n * 3], pos[n * 3 + 1], pos[n * 3 + 2]);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(n);
  }
  for (let n = 0; n < ids.length; n++) {
    let best = SEWN,
      found = -1;
    const [x, y, z] = pos.subarray(n * 3, n * 3 + 3);
    for (let q = 0; q < 27; q++) {
      const near = cells.get(
        key(x + ((q % 3) - 1) * SEWN, y + ((((q / 3) | 0) % 3) - 1) * SEWN, z + (((q / 9) | 0) - 1) * SEWN),
      );
      for (const m of near ?? []) {
        if (part[m] === part[n] && Math.abs(m - n) < 3) continue;
        const d = Math.hypot(pos[m * 3] - x, pos[m * 3 + 1] - y, pos[m * 3 + 2] - z);
        // 한 조각 안에서는 같은 자리에 겹쳐 둔 칸(옆솔기, 배 가운데)만 짝이다
        if (part[m] === part[n] && d > 1e-5) continue;
        if (d < best) [best, found] = [d, m];
      }
    }
    if (found >= 0) pairs.push(n, found);
  }
  return Uint32Array.from(pairs);
}

/** 옷의 모든 점이 그물의 어느 점들을 따라갈지. 옷감은 둘레의 네 점, 부품은 서 있을 때 가까운 점들 */
export function follow(sewn, net, parts = []) {
  const total = sewn.pos.length / 3,
    near = new Uint32Array(total * 4),
    part = new Float32Array(total * 4),
    done = new Uint8Array(total);
  for (const { first, cols, rows, start, is, js } of net.grids)
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const v = first + i * cols + j,
          a = Math.min(is.length - 2, (i / net.step) | 0),
          b = Math.min(js.length - 2, (j / net.step) | 0),
          u = (i - is[a]) / (is[a + 1] - is[a]),
          w = (j - js[b]) / (js[b + 1] - js[b]),
          n = start + a * js.length + b;
        near.set([n, n + 1, n + js.length, n + js.length + 1], v * 4);
        part.set([(1 - u) * (1 - w), (1 - u) * w, u * (1 - w), u * w], v * 4);
        done[v] = 1;
      }
  const all = Array.from(net.ids.keys()).filter((n) => !net.open[n]),
    find = nearest(net.pos, all);
  // 버클처럼 딱딱한 부품은 모든 점이 가운데와 똑같이 옮겨 가야 휘지 않는다
  const stiff = new Map(),
    still = new Set(), // 머리에 쓴 모자는 옷감에 끌려가지 않고 뼈만 따라간다
    hoods = []; // 그 가운데 목솔기에 박은 조각. 솔기에 가까울수록 몸판을 따라간다
  let first = 0;
  for (const { pos, cols, rows, sewnBy, stiff: middle, still: alone } of parts) {
    if (sewnBy) hoods.push({ first, cols, rows, sewnBy });
    if (middle) for (let v = first; v < first + pos.length / 3; v++) stiff.set(v, middle);
    if (alone) for (let v = first; v < first + pos.length / 3; v++) still.add(v);
    first += pos.length / 3;
  }
  for (let v = 0; v < total; v++) {
    if (done[v] || still.has(v)) continue;
    const middle = stiff.get(v);
    if (middle && middle === stiff.get(v - 1)) {
      // 같은 부품의 앞 점과 가운데가 같으므로 찾은 것도 같다
      near.copyWithin(v * 4, v * 4 - 4, v * 4);
      part.copyWithin(v * 4, v * 4 - 4, v * 4);
      continue;
    }
    const found = find(middle ?? sewn.pos.subarray(v * 3, v * 3 + 3), 4),
      weights = found.map(([d]) => 1 / (d + 1e-6)),
      sum = weights.reduce((a, b) => a + b, 0);
    found.forEach(([, n], k) => {
      near[v * 4 + k] = n;
      part[v * 4 + k] = weights[k] / sum;
    });
  }
  // 소매의 솔기 쪽 줄은 몸판을 따라가서 솔기가 벌어지지 않는다
  const sewnTo = [];
  for (const { first, cols, seam, start } of net.grids) {
    if (!seam) continue;
    const findPanel = nearest(
      net.pos,
      all.filter((n) => n < start && net.grids.every((g) => !g.seam || n < g.start)),
    );
    for (let v = first; v < first + seam * cols; v++) {
      const found = findPanel(sewn.pos.subarray(v * 3, v * 3 + 3), 4),
        weights = found.map(([d]) => 1 / (d + 1e-6)),
        sum = weights.reduce((a, b) => a + b, 0),
        row = ((v - first) / cols) | 0;
      sewnTo.push({
        v,
        share: 1 - smooth(1, seam, row),
        near: found.map(([, n], k) => [n, weights[k] / sum]),
      });
    }
  }
  const onLimb = (n) => net.grids.some((g) => g.limb && n >= g.start && n < g.start + g.is.length * g.js.length),
    panels = hoods.length ? nearest(net.pos, all.filter((n) => !onLimb(n))) : null;
  for (const { first, cols, rows, sewnBy } of hoods)
    for (let j = 0; j < cols; j++) {
      const found = panels(sewn.pos.subarray((first + j) * 3, (first + j) * 3 + 3), 4),
        weights = found.map(([d]) => 1 / (d + 1e-6)),
        sum = weights.reduce((a, b) => a + b, 0),
        seam = found.map(([, n], k) => [n, weights[k] / sum]);
      for (let i = 0; i < rows; i++) {
        const share = sewnBy(i);
        if (share > 0) sewnTo.push({ v: first + i * cols + j, share, near: seam });
      }
    }
  return { near, part, sewnTo };
}

/** 그물의 네모칸으로 만든 듬성한 옷. 털과 견줄 때 쓴다. 그물이 아닌 부품은 그대로 둔다 */
export function coarse({ index, edge }, { grids, ids }) {
  const out = [],
    inNet = new Uint8Array(edge.length / 2);
  for (const { first, cols, rows, start, is, js } of grids) {
    inNet.fill(1, first, first + cols * rows);
    for (let i = 0; i < is.length - 1; i++)
      for (let j = 0; j < js.length - 1; j++) {
        const n = start + i * js.length + j,
          [a, b, c, d] = [ids[n], ids[n + 1], ids[n + js.length], ids[n + js.length + 1]];
        out.push(a, c, b, b, c, d);
      }
  }
  for (let i = 0; i < index.length; i += 3)
    if (!inNet[index[i]]) out.push(index[i], index[i + 1], index[i + 2]);
  return Uint32Array.from(out);
}
