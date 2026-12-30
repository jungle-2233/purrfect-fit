// 신발의 모양들: 벨크로 부츠, 장화, 고무 신발, 운동화, 클로그. 실제 상품의 사진을 보고 만들었다.
// 만드는 함수는 { mesh, rigid(발바닥 뼈만 따라감) } 목록을 돌려준다.
import * as THREE from "three";
import { add, cross, len, mix, smooth, sub, unit } from "../headwear/head.js";
import { cord, sheet } from "../headwear/shapes.js";
import { lastOf } from "./last.js";

const TURN = 2 * Math.PI;
const cloth = (kit, { bump, map, repeat, ...o }) =>
  new THREE.MeshStandardMaterial({ roughness: 0.86, envMapIntensity: 0.8, side: THREE.DoubleSide, ...o, ...(map ? { map: kit.image(map, true, repeat) } : {}), ...(bump ? { bumpMap: kit.image(bump, false, repeat) } : {}) });
const rubber = (kit, { bump, map, repeat, ...o }) =>
  new THREE.MeshPhysicalMaterial({ roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.25, envMapIntensity: 0.9, side: THREE.DoubleSide, ...o, ...(map ? { map: kit.image(map, true, repeat) } : {}), ...(bump ? { bumpMap: kit.image(bump, false, repeat) } : {}) });

/** 겉면에서 바깥을 보는 방향 */
function outOf(at, u, t) {
  const e = 0.004,
    b = Math.min(1 - e, Math.max(e, t)),
    around = sub(at(u + e, b), at(u - e, b)),
    up = sub(at(u, b + e), at(u, b - e));
  return unit(cross(around, up));
}
/** 겉면에서 off(m)만큼 띄운 자리 */
const lift = (at, u, t, off) => (off ? add(at(u, t), outOf(at, u, t), off) : at(u, t));
/** 높이 t에서 한 바퀴의 길이와, t가 1만큼 갈 때의 길이(앞쪽) */
const spanOf = (at, t, u = 0) => {
  let round = 0;
  for (let i = 0; i < 24; i++) round += len(sub(at((i + 1) / 24, t), at(i / 24, t)));
  return { round, up: len(sub(at(u, t + 0.03), at(u, t - 0.03))) / 0.06 };
};

/** 몸판. 목에는 천의 두께만큼 안으로 접힌 테를 두른다 */
function upper(at, foot, material, { lining, thick = 0.0014, from = 0 } = {}) {
  const out = [{ mesh: new THREE.Mesh(sheet(72, 44, (u, v) => at(u, mix(from, 1, v)), { uvAt: (u, v) => [u, mix(from, 1, v)], around: true }), material) }],
    inner = (u, v) => {
      const p = at(u, 1),
        leg = foot.leg(p[1]),
        c = [leg.x, p[1] - v * v * foot.long * 0.16, leg.z],
        k = 1 - (v * thick * 2.4) / Math.max(1e-4, Math.hypot(p[0] - c[0], p[2] - c[2])) - smooth(0.4, 1, v) * 0.12;
      return [c[0] + (p[0] - c[0]) * k, c[1], c[2] + (p[2] - c[2]) * k];
    };
  out.push({ mesh: new THREE.Mesh(sheet(72, 6, inner, { around: true }), lining) });
  return out;
}

/** 밑창. bottom = 무늬가 있는 바닥, wide = 몸판 밖으로 나온 폭, tall = 두께(m), ribs = 옆면의 골 수, spring = 앞코가 들린 정도 */
function sole(at, foot, material, bottom, { wide, tall, ribs = 0, spring = 0 }) {
  const c = [foot.x, 0, (foot.toe + foot.heel) / 2],
    // [바깥으로 나온 정도, 높이] 바닥 가운데 → 가장자리 → 옆 → 위
    side = [[-1, 0], [-0.55, 0], [-0.22, 0], [-0.05, 0], [0.35, 0.03], [0.8, 0.16], [1, 0.4], [1, 0.7], [0.82, 0.94], [0.4, 1], [-0.4, 0.98]],
    part = (first, last) => sheet(
      ribs ? ribs * 8 : 72,
      last - first,
      (u, v) => {
        const [k, h] = side[first + Math.round(v * (last - first))],
          p = at(u, 0),
          away = unit([p[0] - c[0], 0, p[2] - c[2]]),
          far = Math.hypot(p[0] - c[0], p[2] - c[2]),
          r = k < 0 ? far * (1 + k) : far + wide * k + (ribs && h > 0.1 && h < 0.98 ? Math.cos(u * TURN * ribs) * wide * 0.16 : 0),
          z = c[2] + away[2] * r;
        return [c[0] + away[0] * r, 0.0006 + h * tall + spring * smooth(0.45, 1.05, (z - c[2]) / (foot.toe - c[2])) * foot.long, z];
      },
      { uvAt: (u, v) => [0.5 + Math.sin(u * TURN) * v * 0.4, 0.5 + Math.cos(u * TURN) * v * 0.6], around: true },
    );
  return [
    { mesh: new THREE.Mesh(part(0, 4), bottom), rigid: true },
    { mesh: new THREE.Mesh(part(4, side.length - 1), material), rigid: true },
  ];
}

/** 높이 t를 도는 띠. wide = 폭(m), off = 두께, tilt = 뒤쪽이 앞쪽보다 낮은 정도 */
function strap(at, t, material, { wide, off = 0.0014, from = 0, to = 1, tilt = 0, uvAt }) {
  const { up } = spanOf(at, t),
    half = wide / 2 / up,
    around = from === 0 && to === 1,
    side = [[-1, -0.0004], [-1, off * 0.7], [-0.9, off], [0.9, off], [1, off * 0.7], [1, -0.0004]],
    end = (u) => (around ? 1 : Math.sqrt(Math.max(0.02, 1 - Math.max(0, Math.abs(u * 2 - 1) - 0.86) ** 2 / 0.14 ** 2)));
  return {
    mesh: new THREE.Mesh(
      sheet(around ? 72 : 32, side.length - 1, (u, v) => {
        const [k, d] = side[Math.round(v * (side.length - 1))],
          a = mix(from, to, u);
        return lift(at, a, t + half * k * end(u) + (tilt * (Math.cos(a * TURN) - 1)) / 2, d);
      }, { uvAt: uvAt ?? ((u, v) => [u, v]), around }),
      material,
    ),
  };
}

/** 띠 위의 자리. 띠는 팽팽해서 오목한 발목을 건너질러 뜬다 */
const taut = (at, t0, wide) => {
  const half = wide / 2 / spanOf(at, t0).up;
  return (u, t) => add(at(u, t0 - half), sub(at(u, t0 + half), at(u, t0 - half)), (t - t0 + half) / (2 * half));
};

/** 겉면에 붙인 그림 한 장. outline(각도) = 가운데에서 가장자리까지(그림 폭의 배수, 최대 0.5), square = 네모난 그림 */
function badge(at, [u0, t0], size, material, { ratio = 1, off = 0.0012, puff = 0, outline, square = false } = {}) {
  const { round, up } = spanOf(at, t0, u0),
    rings = 10,
    round48 = 48,
    pos = [],
    uv = [],
    index = [];
  for (let j = 0; j <= rings; j++)
    for (let i = 0; i <= round48; i++) {
      const a = (i / round48) * TURN,
        k = Math.min(1, j / (rings - 1)),
        r = outline ? outline(a) : square ? 0.5 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) : 0.5,
        x = Math.cos(a) * r * k,
        y = Math.sin(a) * r * k * (outline ? 1 : ratio);
      pos.push(...lift(at, u0 + (x * size) / round, t0 + (y * size) / up, j === rings ? 0 : off + puff * Math.sqrt(1 - k ** 6)));
      uv.push(0.5 + x, 0.5 + (outline ? y : y / ratio));
      if (j < rings && i < round48) {
        const p = j * (round48 + 1) + i,
          q = p + round48 + 1;
        index.push(p, p + 1, q, q, p + 1, q + 1);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return { mesh: new THREE.Mesh(g, material) };
}
const picture = (kit, name, o = {}) => new THREE.MeshStandardMaterial({ map: kit.image(name), roughness: 0.6, side: THREE.DoubleSide, ...o });
/** 글자처럼 바탕이 비치는 그림 */
const printed = (kit, name, o) => picture(kit, name, { alphaTest: 0.5, ...o });

const rim = (at, material, r, off = 0) => ({ mesh: new THREE.Mesh(cord(Array.from({ length: 48 }, (_, i) => lift(at, i / 48, 1, off)), r, { closed: true }), material) });

/** 벨크로 두 줄을 감는 천 부츠 */
function boot(foot, item, kit) {
  const L = foot.long,
    base = lastOf(foot, [
      { front: 0.05, toe: 1, heel: 1, wide: 1, n: 2.5, out: 0.02 },
      { front: 0.24, toe: 1, heel: 1, wide: 1, n: 2.4, out: 0.045 },
      { front: 0.5, back: 0.44, toe: 0.7, heel: 0.8, wide: 0.86, n: 2.2, out: 0.03 },
      { front: 0.72, back: 0.66, toe: 0.24, heel: 0.4, wide: 0.5, n: 2, out: 0.02 },
      { front: 0.95, back: 0.92, toe: 0.05, heel: 0.12, wide: 0.24, n: 2, out: 0.015 },
      { front: 1.22, back: 1.2, toe: 0.04, heel: 0.1, wide: 0.28, n: 2, out: 0.03 },
    ], 0.0016),
    // 벨크로로 조인 천이라 띠 사이가 부풀고 목이 잔주름진다
    at = (u, t) => {
      const p = base(u, t),
        k = smooth(0.86, 1, t),
        gather = (Math.cos(u * TURN * 11) * 0.5 + Math.cos(u * TURN * 7 + 1.3) * 0.5) * 0.013 * L * k,
        fold = Math.sin(t * 41 + Math.sin(u * TURN * 2) * 1.6) * 0.007 * L * smooth(0.3, 0.45, t);
      const leg = foot.leg(p[1]),
        d = [p[0] - leg.x, 0, p[2] - leg.z],
        n = unit(d);
      return add(p, n, gather + fold * (1 - k));
    },
    skin = cloth(kit, { color: item.colorCode, bump: "canvas.webp", bumpScale: 1.3, repeat: [3, 2] }),
    belt = cloth(kit, { color: item.belt, bump: "velcro.webp", bumpScale: 1.6, repeat: [9, 1], roughness: 0.95 }),
    outer = foot.side > 0 ? 0.09 : -0.09;
  return [
    ...upper(at, foot, skin, { lining: cloth(kit, { color: item.lining ?? item.colorCode }), thick: 0.05 * L }),
    ...sole(at, foot, cloth(kit, { color: "#1b1b1d", roughness: 0.75 }), cloth(kit, { color: "#1b1b1d", bump: "tread.webp", bumpScale: 2, repeat: [2, 2], roughness: 0.75 }), { wide: 0.022 * L, tall: 0.1 * L }),
    strap(at, 0.53, belt, { wide: 0.2 * L, off: 0.026 * L }),
    strap(at, 0.55, belt, { wide: 0.19 * L, off: 0.05 * L, from: foot.side > 0 ? 0.2 : 0.5, to: foot.side > 0 ? 0.5 : 0.8 }),
    strap(at, 0.79, belt, { wide: 0.21 * L, off: 0.026 * L }),
    badge(taut(at, 0.79, 0.21 * L), [outer * 0.7, 0.79], 0.42 * L, printed(kit, item.label), { ratio: 0.5, off: 0.032 * L }),
    rim(at, skin, 0.018 * L),
  ];
}

/** 병아리·계란 얼굴이 붙은 고무 장화 */
function rain(foot, item, kit) {
  const L = foot.long,
    base = lastOf(foot, [
      { front: 0.05, toe: 1, heel: 1, wide: 1, n: 2.5, out: 0.045 },
      { front: 0.28, toe: 1, heel: 1, wide: 1, n: 2.35, out: 0.07 },
      { front: 0.58, back: 0.48, toe: 0.78, heel: 0.85, wide: 0.92, n: 2.2, out: 0.05 },
      { front: 0.86, back: 0.76, toe: 0.32, heel: 0.45, wide: 0.6, n: 2.1, out: 0.035 },
      { front: 1.1, back: 1.04, toe: 0.12, heel: 0.2, wide: 0.42, n: 2, out: 0.03 },
      { front: 1.34, back: 1.3, toe: 0.3, heel: 0.42, wide: 0.72, n: 2, out: 0.05 },
    ], 0.0018),
    at = (u, t) => add(base(u, t), [0, 1, 0], smooth(0.9, 1, t) * 0.035 * L * Math.cos(u * TURN * 2)),
    glossy = (o = {}) => rubber(kit, { color: item.colorCode, bump: "soft.webp", bumpScale: 0.5, ...o }),
    face = foot.side > 0 ? item.faces[0] : item.faces[1],
    blob = foot.side > 0 ? (a) => 0.455 + 0.02 * Math.cos(a * 2) : (a) => 0.43 + 0.036 * Math.cos(a * 5 + 0.7) + 0.016 * Math.cos(a * 3 + 2);
  return [
    ...upper(at, foot, glossy(), { lining: glossy(), thick: 0.05 * L }),
    ...sole(at, foot, glossy(), glossy({ bump: "tread.webp", bumpScale: 1.5, repeat: [2, 2] }), { wide: 0.03 * L, tall: 0.13 * L }),
    strap(at, 0.76, cloth(kit, { color: item.belt, bump: "velcro.webp", bumpScale: 1.8, repeat: [10, 1] }), { wide: 0.25 * L, off: 0.03 * L }),
    badge(taut(at, 0.76, 0.25 * L), [0, 0.76], 0.76 * L, printed(kit, item.label), { ratio: 0.25, off: 0.036 * L, square: true }),
    badge(at, [0, 0.44], 0.74 * L, picture(kit, face, { roughness: 0.4 }), { off: 0.012 * L, puff: 0.04 * L, outline: blob }),
    rim(at, glossy(), 0.026 * L),
  ];
}

/** 풍선처럼 늘여 신기는 얇은 고무 신발 */
function balloon(foot, item, kit) {
  const L = foot.long,
    base = lastOf(foot, [
      { front: 0.012, toe: 0.9, heel: 0.84, wide: 0.84, n: 2.1, out: 0 },
      { front: 0.14, toe: 1, heel: 1, wide: 1, n: 2.1, out: 0.05 },
      { front: 0.38, toe: 0.98, heel: 1, wide: 1, n: 2.05, out: 0.085 },
      { front: 0.64, back: 0.6, toe: 0.66, heel: 0.78, wide: 0.86, n: 2, out: 0.06 },
      { front: 0.86, back: 0.82, toe: 0.12, heel: 0.24, wide: 0.34, n: 2, out: 0.012 },
      { front: 0.98, back: 0.96, toe: 0, heel: 0, wide: 0.04, n: 2, out: 0.004 },
      { front: 1.14, back: 1.12, toe: 0.08, heel: 0.12, wide: 0.24, n: 2, out: 0.02 },
    ], 0.001),
    // 발목에서 퍼져 나가는 주름
    at = (u, t) => {
      const p = base(u, t),
        k = Math.exp(-(((t - 0.66) / 0.16) ** 2)),
        leg = foot.leg(p[1]);
      return add(p, unit([p[0] - leg.x, 0, p[2] - leg.z]), k * L * (0.024 * Math.cos(u * TURN * 9 + Math.sin(u * TURN * 2) * 1.5) + 0.01 * Math.cos(u * TURN * 14 + 2)));
    },
    latex = rubber(kit, { color: item.colorCode, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35, bump: "crease.webp", bumpScale: 0.55, repeat: [2, 1] }),
    under = sheet(72, 6, (u, v) => {
      const p = at(u, 0);
      return [mix(foot.x, p[0], v), mix(0.0005, p[1], v ** 4), mix((foot.toe + foot.heel) / 2, p[2], v)];
    }, { around: true });
  return [...upper(at, foot, latex, { lining: latex, thick: 0.012 * L }), { mesh: new THREE.Mesh(under, latex) }, rim(at, latex, 0.024 * L)];
}

/** 메시 운동화 */
function sneaker(foot, item, kit) {
  const L = foot.long,
    at = lastOf(foot, [
      { front: 0.1, toe: 1, heel: 1, wide: 1, n: 2.6, out: 0.03 },
      { front: 0.3, toe: 1, heel: 1, wide: 1, n: 2.5, out: 0.05 },
      { front: 0.52, back: 0.46, toe: 0.82, heel: 0.86, wide: 0.92, n: 2.3, out: 0.035 },
      { front: 0.76, back: 0.7, toe: 0.4, heel: 0.5, wide: 0.62, n: 2.1, out: 0.025 },
      { front: 0.98, back: 0.95, toe: 0.12, heel: 0.2, wide: 0.36, n: 2, out: 0.02 },
      { front: 1.2, back: 1.17, toe: 0.05, heel: 0.12, wide: 0.28, n: 2, out: 0.022 },
    ], 0.0018),
    outer = foot.side > 0 ? 0.22 : 0.78,
    gray = cloth(kit, { color: item.belt, bump: "velcro.webp", bumpScale: 1, repeat: [9, 1], roughness: 0.8 }),
    grip = (o = {}) => rubber(kit, { color: item.soleColor, roughness: 0.6, clearcoat: 0.1, ...o }),
    dark = cloth(kit, { color: "#17181a", bump: "canvas.webp", repeat: [4, 1] });
  return [
    ...upper(at, foot, cloth(kit, { map: item.texture, bump: "mesh.webp", bumpScale: 1.6, roughness: 0.78 }), { lining: dark, thick: 0.06 * L }),
    ...sole(at, foot, grip(), grip({ bump: "lugs.webp", bumpScale: 4 }), { wide: 0.05 * L, tall: 0.17 * L, spring: 0.05, ribs: 26 }),
    strap(at, 0.84, gray, { wide: 0.2 * L, off: 0.034 * L }),
    strap(at, 0.84, cloth(kit, { color: item.line, roughness: 0.6 }), { wide: 0.022 * L, off: 0.04 * L }),
    strap(at, 0.84, cloth(kit, { color: "#101113", roughness: 0.45 }), { wide: 0.25 * L, off: 0.06 * L, from: outer - 0.035, to: outer + 0.035 }),
    rim(at, gray, 0.024 * L),
  ];
}

/** 구멍 난 고무 클로그 */
function clog(foot, item, kit) {
  const L = foot.long,
    at = lastOf(foot, [
      { front: 0.1, toe: 1, heel: 1, wide: 1, n: 2.5, out: 0.06 },
      { front: 0.3, back: 0.2, toe: 1, heel: 1, wide: 1, n: 2.4, out: 0.085 },
      { front: 0.52, back: 0.27, toe: 0.86, heel: 1, wide: 0.98, n: 2.25, out: 0.075 },
      { front: 0.68, back: 0.31, toe: 0.5, heel: 0.98, wide: 0.92, n: 2.1, out: 0.07 },
      { front: 0.74, back: 0.33, toe: 0.32, heel: 0.96, wide: 0.88, n: 2.05, out: 0.06 },
    ], 0.002),
    foam = (o = {}) => rubber(kit, { color: item.colorCode, roughness: 0.5, clearcoat: 0.15, clearcoatRoughness: 0.5, ...o }),
    holes = [[0, 0.44], [-0.055, 0.5], [0.055, 0.5], [0, 0.6], [-0.075, 0.64], [0.075, 0.64], [-0.045, 0.75], [0.045, 0.75], [-0.1, 0.52], [0.1, 0.52]],
    slots = [0.15, 0.19, 0.23, 0.77, 0.81, 0.85],
    inside = new THREE.MeshStandardMaterial({ color: new THREE.Color(item.colorCode).multiplyScalar(0.22), roughness: 1, side: THREE.DoubleSide }),
    // 뒤꿈치 끈: 양옆의 단추에서 뒤로 돈다
    pin = 0.3,
    back = (u) => {
      const a = mix(pin, 1 - pin, u),
        p = lift(at, a, 0.82, 0.05 * L),
        k = Math.sin(u * Math.PI);
      return [p[0], p[1] + (0.1 + 0.2 * k) * L, p[2] - k * 0.02 * L];
    },
    out = [
      ...upper(at, foot, foam(), { lining: foam(), thick: 0.05 * L }),
      ...sole(at, foot, foam(), foam({ bump: "tread.webp", bumpScale: 2, repeat: [2, 2] }), { wide: 0.075 * L, tall: 0.2 * L, ribs: 34, spring: 0.03 }),
      rim(at, foam(), 0.04 * L),
      { mesh: new THREE.Mesh(cord(Array.from({ length: 24 }, (_, i) => back(i / 23)), 0.036 * L, { sides: 10 }), foam()) },
      ...holes.map((spot) => badge(at, spot, 0.082 * L, inside, { off: 0.004 * L })),
      ...slots.map((u) => badge(at, [u, 0.2], 0.09 * L, inside, { off: 0.004 * L, ratio: 0.7 })),
    ];
  for (const u of [pin, 1 - pin]) {
    const p = lift(at, u, 0.82, 0.05 * L);
    out.push({ mesh: new THREE.Mesh(new THREE.SphereGeometry(0.052 * L, 16, 12).scale(0.6, 1, 1).translate(p[0], p[1] + 0.09 * L, p[2]), rubber(kit, { color: "#232326" })) });
  }
  return out.map((o) => ({ ...o, rigid: true }));
}

/** 신발 종류마다 만드는 함수와, 신발 목의 앞뒤 높이(발 길이의 배수), 앞발에만 신는지 */
export const KINDS = {
  boot: { make: boot, top: [1.16, 1.14] },
  rain: { make: rain, top: [1.27, 1.23] },
  balloon: { make: balloon, top: [1.05, 1.03] },
  sneaker: { make: sneaker, top: [1.14, 1.11] },
  clog: { make: clog, top: [0.7, 0.42], frontOnly: true },
};
