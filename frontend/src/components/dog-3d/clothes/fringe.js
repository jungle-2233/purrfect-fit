// 판초 밑단에 달린 술
import { clamp, mix } from "./grid.js";
import { AROUND, BACK } from "./poncho-cut.js";
import { FPS } from "./poncho-drape.js";

/** 술: 밑단에 매단 짧은 실을 떨어뜨려 놓는다. */
export function makeFringe(body, item, F, back, collide, lift) {
  const { shape } = item,
    color = [1, 3, 5].map((i) => parseInt(item.fringeColor.slice(i, i + 2), 16) / 255),
    last = F.at(-1),
    up = F.at(-5),
    KNOTS = 8,
    SIDES = 6,
    RINGS = 11,
    [nb, nf] = shape.fringeCount,
    spots = [
      ...Array.from({ length: nb }, (_, k) => mix(1, BACK * 2 - 1, k / (nb - 1))),
      ...Array.from({ length: nf }, (_, k) => mix(BACK * 2 + 4, AROUND * 2 - 4, k / (nf - 1))),
    ].map(Math.round),
    out = {
      pos: [],
      uv: [],
      edge: [],
      s: [],
      c: [],
      free: [],
      tint: [],
      cols: SIDES + 1,
      rows: 0,
      strips: RINGS,
      flip: true,
    };
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (const j of spots) {
    const len = (shape.fringeCm / 28) * back * 1 * mix(0.88, 1.1, random()),
      seg = len / (KNOTS - 1),
      root = last[j],
      dir = root.map((v, k) => v - up[j][k]),
      l = Math.hypot(...dir),
      aim = dir.map((v) => v / l),
      X = new Float32Array(KNOTS * 3),
      P = new Float32Array(KNOTS * 3),
      V = new Float32Array(KNOTS * 3);
    for (let k = 0; k < KNOTS; k++)
      for (let a = 0; a < 3; a++)
        X[k * 3 + a] = root[a] + aim[a] * seg * k + (k ? (random() - 0.5) * 0.003 : 0);
    for (let step = 0; step < 130; step++) {
      P.set(X);
      for (let k = 1; k < KNOTS; k++) {
        V[k * 3 + 1] -= (9.8 / FPS) * 0.5;
        for (let a = 0; a < 3; a++) X[k * 3 + a] += V[k * 3 + a] / FPS;
      }
      for (let n = 0; n < 12; n++) {
        for (let a = 0; a < 3; a++) X[3 + a] = X[3 + a] * 0.95 + (root[a] + aim[a] * seg) * 0.05;
        for (let k = 0; k < KNOTS - 1; k++) {
          const o = k * 3,
            dx = X[o + 3] - X[o],
            dy = X[o + 4] - X[o + 1],
            dz = X[o + 5] - X[o + 2],
            m = 1 - seg / (Math.hypot(dx, dy, dz) + 1e-9),
            w = k ? 0.5 : 1;
          X[o + 3] -= dx * m * w;
          X[o + 4] -= dy * m * w;
          X[o + 5] -= dz * m * w;
          if (k) {
            X[o] += dx * m * w;
            X[o + 1] += dy * m * w;
            X[o + 2] += dz * m * w;
          }
        }
      }
      for (let k = 1; k < KNOTS; k++) {
        if (collide(X, k * 3, lift))
          for (let a = 0; a < 3; a++) X[k * 3 + a] -= (X[k * 3 + a] - P[k * 3 + a]) * 0.3;
        for (let a = 0; a < 3; a++) V[k * 3 + a] = (X[k * 3 + a] - P[k * 3 + a]) * FPS * 0.93;
      }
    }
    const shade = mix(0.94, 1.05, random()),
      knot = (u) => {
        const t = clamp(u, 0, 1) * (KNOTS - 1),
          i = Math.min(KNOTS - 2, t | 0),
          b = t - i,
          p = (k) => {
            const q = clamp(k, 0, KNOTS - 1) * 3;
            return [X[q], X[q + 1], X[q + 2]];
          },
          [A, B, C, D] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
        return B.map(
          (v, a) =>
            v +
            0.5 *
              b *
              (C[a] - A[a] + b * (2 * A[a] - 5 * v + 4 * C[a] - D[a] + b * (3 * (v - C[a]) + D[a] - A[a]))),
        );
      };
    for (let i = 0; i < RINGS; i++) {
      const u = i / (RINGS - 1),
        p = knot(u),
        n = knot(u + 0.03),
        q = knot(u - 0.03),
        t = n.map((v, a) => v - q[a]),
        tl = Math.hypot(...t),
        d = t.map((v) => v / tl),
        a1 = [d[1] * 0.9 - d[2] * 0.2, d[2] * 0.3 - d[0] * 0.9, d[0] * 0.2 - d[1] * 0.3],
        al = Math.hypot(...a1),
        A = a1.map((v) => v / al),
        B = [d[1] * A[2] - d[2] * A[1], d[2] * A[0] - d[0] * A[2], d[0] * A[1] - d[1] * A[0]],
        r =
          ((u < 0.06
            ? mix(0.001, 0.0017, u / 0.06)
            : u > 0.8
              ? mix(0.0018, 0.0008, (u - 0.8) / 0.2)
              : 0.0018) *
            back) /
          0.25,
        [s, c] = body.polar(...p);
      for (let e = 0; e <= SIDES; e++) {
        const g = (e / SIDES) * 2 * Math.PI,
          x = Math.cos(g) * r,
          y = Math.sin(g) * r;
        out.pos.push(p[0] + A[0] * x + B[0] * y, p[1] + A[1] * x + B[1] * y, p[2] + A[2] * x + B[2] * y);
        out.uv.push(e / SIDES, (u * len) / 0.012);
        out.edge.push(1, 9);
        out.tint.push(...color.map((v) => v * shade), 1);
        out.free.push(0.35 + 0.55 * u);
        out.s.push(s);
        out.c.push(c);
      }
    }
    out.rows += RINGS;
  }
  return out;
}
