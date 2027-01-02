// 모자를 이루는 모양들: 끈, 띠, 천, 방울.
import * as THREE from "three";
import { add, cross, len, sub, unit } from "./head.js";

export function geometryOf(pos, index, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** 가로 cols, 세로 rows 칸의 판. at(가로 0~1, 세로 0~1) => 점. around = 양옆이 이어졌는지 */
export function sheet(cols, rows, at, { uvAt = (u, v) => [u, v], around = false } = {}) {
  const pos = [],
    uv = [],
    index = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      pos.push(...at(i / cols, j / rows));
      uv.push(...uvAt(i / cols, j / rows));
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i,
        b = a + cols + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = geometryOf(pos, index, uv);
  if (around) {
    // 이어진 자리의 명암이 끊기지 않게 양끝의 방향을 맞춘다
    const nor = g.attributes.normal;
    for (let j = 0; j <= rows; j++) {
      const a = j * (cols + 1),
        b = a + cols,
        n = unit([0, 1, 2].map((k) => nor.array[a * 3 + k] + nor.array[b * 3 + k]));
      nor.setXYZ(a, ...n);
      nor.setXYZ(b, ...n);
    }
  }
  return g;
}

/** 점들을 잇는 둥근 끈 */
export function cord(points, radius, { closed = false, sides = 8, flat = 1 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, "centripetal"),
    g = new THREE.TubeGeometry(curve, points.length * 3, radius, sides, closed);
  if (flat !== 1) g.scale(1, 1, flat);
  return g;
}

/** 점들을 잇는 납작한 띠. outs = 점마다 바깥을 보는 방향 */
export function band(points, outs, wide, thick = 0.0006) {
  const last = points.length - 1,
    rim = points.map((p, i) => {
      const along = unit(sub(points[Math.min(last, i + 1)], points[Math.max(0, i - 1)])),
        side = unit(cross(along, outs[i])),
        out = unit(cross(side, along)),
        w = (typeof wide === "function" ? wide(i / last) : wide) / 2;
      return [[-w, 0], [-w * 0.92, thick], [w * 0.92, thick], [w, 0], [w * 0.92, -thick], [-w * 0.92, -thick], [-w, 0]].map(([x, y]) => add(add(p, side, x), out, y));
    });
  return sheet(6, last, (u, v) => rim[Math.round(v * last)][Math.round(u * 6)]);
}

/**
 * 방향마다의 겉면에서 inside가 0보다 큰 곳만 남긴 천. 가장자리를 따라 잘라서 매끈하다.
 * @param place (방향) => 점, inside (방향) => 값
 * @returns { cloth, edges 가장자리의 점 목록들(닫힌 고리), flip }
 */
export function shell(place, inside, { cols = 160, rows = 64, deepest = 1.95, uvAt }) {
  const way = (i, j) => {
      const a = (i / cols) * 2 * Math.PI,
        b = (j / rows) * deepest;
      return [Math.sin(a) * Math.sin(b), Math.cos(b), Math.cos(a) * Math.sin(b)];
    },
    pos = [],
    uv = [],
    index = [],
    segments = [],
    made = new Map();
  const corner = (key, w) => {
    if (!made.has(key)) {
      const p = place(w);
      made.set(key, pos.length / 3);
      pos.push(...p);
      uv.push(...uvAt(p, w));
    }
    return made.get(key);
  };
  const value = new Map(),
    valueAt = (i, j) => {
      const key = `${j ? i % cols : 0},${j}`;
      if (!value.has(key)) value.set(key, inside(way(i, j)));
      return value.get(key);
    },
    vertex = ([i, j]) => corner(`${j ? i % cols : 0},${j}`, way(i, j)),
    /** 두 꼭짓점 사이에서 값이 0이 되는 자리 */
    between = (a, b) => {
      const [ka, kb] = [a, b].map(([i, j]) => `${j ? i % cols : 0},${j}`),
        [p, q] = ka < kb ? [a, b] : [b, a];
      let [lo, hi] = [0, 1];
      const at = (t) => unit(way(...p).map((v, k) => v + (way(...q)[k] - v) * t)),
        first = inside(at(0)) > 0;
      for (let n = 0; n < 12; n++) {
        const t = (lo + hi) / 2;
        if (inside(at(t)) > 0 === first) lo = t;
        else hi = t;
      }
      return corner(ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`, at((lo + hi) / 2));
    };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      for (const tri of [[[i, j], [i, j + 1], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i + 1, j]]]) {
        const inn = tri.map(([a, b]) => valueAt(a, b) > 0),
          count = inn.filter(Boolean).length;
        if (count === 3) index.push(...tri.map(vertex));
        else if (count) {
          const k = inn.indexOf(count === 1),
            [a, b, c] = [tri[k], tri[(k + 1) % 3], tri[(k + 2) % 3]],
            ab = between(a, b),
            ac = between(a, c);
          if (count === 1) index.push(vertex(a), ab, ac);
          else index.push(ab, vertex(b), vertex(c), ab, vertex(c), ac);
          segments.push(count === 1 ? [ab, ac] : [ac, ab]);
        }
      }
  return { cloth: geometryOf(pos, index, uv), edges: loopsOf(segments).map((loop) => loop.map((v) => pos.slice(v * 3, v * 3 + 3))) };
}

function loopsOf(segments) {
  const next = new Map();
  for (const [a, b] of segments) if (a !== b) next.set(b, a);
  const loops = [];
  while (next.size) {
    const [start] = next.keys(),
      loop = [];
    for (let at = start; next.has(at);) {
      loop.push(at);
      const to = next.get(at);
      next.delete(at);
      at = to;
    }
    if (loop.length > 12) loops.push(loop);
  }
  return loops;
}

/** 가까운 점을 솎아 고른 간격으로 만들고 부드럽게 편다 */
export function even(points, gap, { closed = true, soft = 2 } = {}) {
  let out = [points[0]];
  for (const p of points) if (len(sub(p, out.at(-1))) >= gap) out.push(p);
  if (closed && out.length > 3 && len(sub(out[0], out.at(-1))) < gap * 0.6) out.pop();
  for (let t = 0; t < soft; t++)
    out = out.map((p, i) => {
      if (!closed && (i === 0 || i === out.length - 1)) return p;
      const [a, b] = [out[(i - 1 + out.length) % out.length], out[(i + 1) % out.length]];
      return p.map((v, k) => v * 0.5 + (a[k] + b[k]) * 0.25);
    });
  return out;
}

export const chance = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

/**
 * 짧은 실이 빽빽한 방울이나 털 테두리.
 * @param roots [{ at 뿌리, way 뻗는 방향, long 길이 }], colors [뿌리 색, 끝 색]
 * 실이 많아서 나눠서 만든다(turns.js)
 */
export function* tufts(roots, wide, [low, high], { bend = 0.25, seed = 7 } = {}) {
  const random = chance(seed),
    from = new THREE.Color(low),
    to = new THREE.Color(high),
    pos = [],
    nor = [],
    col = [],
    index = [];
  for (const [i, { at, way, long, out = way }] of roots.entries()) {
    if (i % 100 === 0) yield;
    const lean = unit(add(way, [random() - 0.5, random() - 0.5, random() - 0.5], bend * 2)),
      side = unit(cross(lean, [random() - 0.5, random() - 0.5, random() - 0.5])),
      other = cross(lean, side),
      shade = 0.82 + random() * 0.3;
    for (const s of [side, other]) {
      const first = pos.length / 3;
      for (let k = 0; k < 3; k++) {
        const t = k / 2,
          p = add(add(at, way, long * t * 0.5), lean, long * t * 0.5),
          w = wide * (1 - 0.55 * t * t),
          c = from.clone().lerp(to, 0.15 + 0.85 * t).multiplyScalar(shade);
        for (const e of [-1, 1]) {
          pos.push(...add(p, s, (e * w) / 2));
          nor.push(...unit(add(out, lean, 0.5)));
          col.push(c.r, c.g, c.b);
        }
        // 앞뒤 어느 쪽에서 봐도 명암이 같게 두 면을 다 넣는다
        const [i0, i1, i2, i3] = [-2, -1, 0, 1].map((q) => first + k * 2 + q);
        if (k) index.push(i0, i1, i2, i1, i3, i2, i0, i2, i1, i1, i2, i3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g.setIndex(index);
}

/** 공 모양 방울의 실뿌리들. core = 실이 시작하는 깊이(반지름의 몇 배) */
export function ball(center, r, count, core = 0.45, rough = 0.12, seed = 3) {
  const random = chance(seed);
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - ((i + 0.5) / count) * 2,
      a = i * 2.399963,
      s = Math.sqrt(1 - y * y),
      way = [Math.cos(a) * s, y, Math.sin(a) * s];
    return { at: add(center, way, r * core), way, long: r * (1 - core) * (1 - rough + random() * rough * 2) };
  });
}

/** 고리를 따라 두르는 털 테두리의 실뿌리들 */
export function fringe(loop, outs, r, count, seed = 5) {
  const random = chance(seed);
  return Array.from({ length: count }, () => {
    const at = random() * loop.length,
      i = Math.floor(at),
      j = (i + 1) % loop.length,
      p = loop[i].map((v, k) => v + (loop[j][k] - v) * (at - i)),
      along = unit(sub(loop[j], loop[i])),
      out = outs[i],
      up = cross(along, out),
      a = random() * 2 * Math.PI,
      way = unit(add(out.map((v) => v * Math.cos(a)), up, Math.sin(a)));
    return { at: add(p, way, r * 0.35), way, long: r * (0.6 + random() * 0.35) };
  });
}
