// 리본꼬깔의 장식: 꼭대기의 망사 리본과 별, 금빛 글자판, 양옆의 작은 리본, 밑단의 망사 주름.
import * as THREE from "three";
import { add, mix, sub, unit } from "./head.js";
import { chance, sheet } from "./shapes.js";

const tulle = (color, opacity) => new THREE.MeshStandardMaterial({ color, transparent: true, opacity, depthWrite: false, roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 1.1 });
const satin = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, side: THREE.DoubleSide, envMapIntensity: 0.9 });

/** 앞을 보는 나비 리본. frame(x, y, z)는 리본의 (옆, 위, 앞)을 머리의 자리로 바꾼다. long = 날개 길이, tall = 날개 폭의 반 */
function bow(frame, { long, tall, lift = 0.3, tails, tailWide = 0.3, puff = 0.2 }) {
  const out = [];
  for (const side of [-1, 1]) {
    const wing = (s, q, face) => {
      const open = 0.13 + 0.87 * Math.sin(Math.min(1, s * 1.08) * Math.PI * 0.5) ** 0.9,
        end = Math.sqrt(Math.max(0, 1 - Math.max(0, (s - 0.62) / 0.38) ** 2.6)) * 0.45 + 0.55, // 끝은 둥글다
        x = long * s * (1 - 0.1 * q * q * s),
        folds = Math.sin(q * 8 + side) * 0.05 * long * (1 - s) * Math.min(1, s * 6);
      return frame(side * x, tall * q * open * end + long * lift * s * s, face * puff * long * Math.sin(Math.PI * Math.min(1, s * 1.02)) * (1 - q * q * 0.8) + folds);
    };
    for (const face of [-1, 1]) out.push(sheet(14, 14, (u, v) => wing(u, v * 2 - 1, face)));
    if (tails)
      out.push(
        sheet(6, 14, (u, v) => {
          const w = tailWide * long * mix(0.35, 1, v),
            fall = tails[side < 0 ? 0 : 1] * long * v;
          return frame(side * (0.12 + 0.5 * v) * long + (u - 0.5) * w * 1.6, -fall + (u - 0.5) * w * side * 0.8, -0.1 * long + 0.08 * long * Math.sin(v * 5 + u * 2) * v);
        }),
      );
  }
  return out;
}

/** 두께가 있는 별. 가운데가 볼록하다 */
function star(frame, r) {
  const pos = [],
    ring = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * 2 * Math.PI,
        d = i % 2 ? r * 0.5 : r;
      return frame(Math.sin(a) * d, Math.cos(a) * d, 0);
    }),
    [front, back] = [frame(0, 0, r * 0.3), frame(0, 0, -r * 0.3)];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % 10];
    pos.push(...front, ...q, ...p, ...back, ...p, ...q);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * @param seat 고깔이 놓인 자리(seatOf), r = 밑 반지름, level = 밑의 높이, high = 꼭대기까지의 높이, at(u, v) = 고깔 겉면의 점(u 0.5가 앞, v 1이 밑)
 * @returns 화면에 그릴 것들
 */
export function makeRibbons(seat, { r, level, high, at }, item, kit) {
  const random = chance(11),
    out = [],
    put = (geometry, material) => out.push({ mesh: new THREE.Mesh(geometry, material) }),
    top = (x, y, z) => seat.point(x, z + r * 0.12, level + high + r * 0.12 + y),
    gold = new THREE.MeshStandardMaterial({ color: "#d9a441", roughness: 0.4, metalness: 0.55, side: THREE.DoubleSide, envMapIntensity: 1.4 });

  // 밑단의 망사 주름 세 겹. 고깔에서 부풀어 나와 아래로 둥글게 처지고, 위 겹일수록 좁다. 접힌 골은 어둡게 칠한다
  const middle = seat.point(0, 0, level);
  for (const [k, wide] of [0.66, 0.5, 0.32].entries()) {
    const n = 17 - k * 2,
      turn = random() * 6,
      foldAt = (u) => Math.sin(u * 2 * Math.PI * n + turn + Math.sin(u * 8 * Math.PI + k) * 1.1),
      [cols, rows] = [300, 9],
      g = sheet(cols, rows, (u, v) => {
        const p = at(u, 0.99 - 0.03 * k),
          way = unit(sub(p, middle)),
          small = Math.sin(u * 2 * Math.PI * Math.round(n * 2.3) + turn * 2),
          far = wide * v * (1 + 0.12 * foldAt(u) * v) + 0.03;
        return add(add(p, way, r * far), seat.up, r * (0.36 * Math.sin(v * 2.3) - 0.2 * v * v + v * (0.13 * foldAt(u) + 0.035 * small) + 0.05 * k));
      }, { around: true }),
      shade = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const v = j / rows,
          c = (0.5 + 0.34 * Math.min(1, v * 1.6)) * (1 + 0.2 * foldAt(i / cols));
        shade.push(c, c * 0.95, c * 0.94);
      }
    g.setAttribute("color", new THREE.Float32BufferAttribute(shade, 3));
    put(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, envMapIntensity: 0.8 }));
  }

  // 꼭대기의 큰 망사 리본. 진주가 드문드문 붙어 있다
  const long = r * 1.55,
    big = { long, tall: r * 0.98, tails: [0.75, 1.15], tailWide: 0.36 };
  for (const g of bow(top, big)) put(g, tulle("#ffffff", 0.52));
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1,
      s = 0.3 + random() * 0.6,
      q = random() * 1.4 - 0.7;
    put(new THREE.SphereGeometry(r * 0.024, 6, 5).translate(...top(side * long * s, r * 0.9 * q * Math.min(1, s * 1.4) + long * 0.3 * s * s, long * 0.2 * Math.sin(Math.PI * s) * (1 - q * q * 0.8))), new THREE.MeshPhysicalMaterial({ color: "#fdf8f0", roughness: 0.25, clearcoat: 0.6 }));
  }
  put(star((x, y, z) => top(x, y, z + r * 0.16), r * 0.36), gold);

  // 앞에 세운 금빛 글자판과 눈송이
  const plate = item.letters,
    w = r * 1.75,
    h = (w * 2) / 3,
    mid = 0.56,
    face = (v) => {
      const p = at(0.5, v); // 고깔 앞면의 선을 따라 세운다
      return p;
    },
    right = unit(sub(seat.point(1, 0, 0), seat.point(0, 0, 0))),
    lean = unit(sub(face(0.2), face(0.9))),
    out3 = unit([lean[1] * right[2] - lean[2] * right[1], lean[2] * right[0] - lean[0] * right[2], lean[0] * right[1] - lean[1] * right[0]].map((v) => -v)),
    ahead = out3[2] < 0 ? out3.map((v) => -v) : out3;
  for (let k = 0; k < 4; k++)
    put(
      sheet(1, 1, (u, v) => add(add(add(face(mid), right, (u - 0.5) * w), lean, (0.5 - v) * h), ahead, r * (0.05 + 0.014 * k)), { uvAt: (u, v) => [u, 1 - v] }),
      new THREE.MeshStandardMaterial({ map: kit.image(plate), alphaTest: 0.5, roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide, envMapIntensity: 1.4, color: k === 3 ? "#ffffff" : "#b8923f" }),
    );

  // 양옆의 작은 빨간 리본
  for (const side of [-1, 1]) {
    const base = at(0.5 + side * 0.19, 0.7),
      way = unit(sub(base, middle)),
      flat = unit([way[0], 0, way[2]]),
      along = [flat[2], 0, -flat[0]];
    for (const g of bow((x, y, z) => add(add(add(base, along, x), seat.up, y), flat, z + r * 0.12), { long: r * 0.36, tall: r * 0.15, lift: 0.5, tails: [1.3, 1.1], tailWide: 0.3, puff: 0.16 })) put(g, satin("#b3142a"));
  }
  return out;
}
