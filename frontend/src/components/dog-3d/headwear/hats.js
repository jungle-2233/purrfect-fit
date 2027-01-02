// 모자: 고깔(cone), 챙 모자(cap), 정자관(crown). 머리에 얹는 자리는 head.js가 잰 겉면으로 정한다.
import * as THREE from "three";
import { add, cross, dot, FINE, len, mix, smooth, spot, sub, unit, wayOf } from "./head.js";
import { makeRibbons } from "./ribbon.js";
import { ball, band, cord, even, fringe, sheet, shell, tufts } from "./shapes.js";

const RAD = Math.PI / 180;
const COVERED = 0.012; // 천이 덮고 넘어가는 혹의 높이(m). 이보다 높이 솟은 것은 귀다
const STRAP = 0.009; // 끈이 살에서 떠 있을 수 있는 거리(m). 갈기처럼 긴 털은 끈이 파고든다
const DEEP = 0.66; // 정자관 바닥의 앞뒤 ÷ 옆
const FORWARD = 38; // 관을 이마 쪽으로 옮길 수 있는 각도(도). 더 옮기면 눈을 가린다
const wayAt = (around, down) => [Math.sin(around) * Math.sin(down), Math.cos(down), Math.cos(around) * Math.sin(down)];
const cloth = (kit, { bump, ...o }) => new THREE.MeshStandardMaterial({ roughness: 0.88, envMapIntensity: 0.72, side: THREE.DoubleSide, ...o, ...(bump ? { bumpMap: kit.image(bump, false) } : {}) });

/** 머리 위에 얹는 자리. lean = 앞으로 기운 각도(도), ahead = 앞으로 옮긴 거리(m). 바닥의 (옆, 앞) 자리마다 겉면의 높이를 잰다 */
function seatOf(head, lean, press, ahead = 0) {
  const up = [0, Math.cos(lean * RAD), Math.sin(lean * RAD)],
    front = [0, -Math.sin(lean * RAD), Math.cos(lean * RAD)],
    point = (x, z, h) => add(add([head.middle[0] + x, head.middle[1], head.middle[2]], front, z + ahead), up, h),
    height = (x, z) => {
      let [lo, hi] = [0, 0.2 * head.scale];
      for (let i = 0; i < 24; i++) {
        const h = (lo + hi) / 2,
          d = sub(point(x, z, h), head.middle);
        if (len(d) < head.reach(unit(d), press)) lo = h;
        else hi = h;
      }
      return lo;
    };
  return { lean, ahead, up, front, point, height };
}

/** 머리통 반쪽의 폭(m) */
export const halfWidth = (head) => (head.reach(wayAt(80 * RAD, 62 * RAD)) + head.reach(wayAt(-80 * RAD, 62 * RAD))) / 2;

/** 두 귀뿌리 사이에 들어가는 반지름 */
function between(head, up) {
  const half = halfWidth(head);
  if (!head.ears[0] || !head.ears[1]) return half;
  const free = head.ears.map((ear) => Math.acos(dot(ear.way, up)) - ear.r);
  return half * Math.sin(Math.max(0.25, Math.min(...free)));
}

/** 눈썹의 높이. 모자의 앞 가장자리는 이보다 위에 둔다 */
const browOf = (head) => Math.max(...head.eyes.map(({ at, r }) => at[1] + r * 1.7));

/** 두 귀 사이가 좁으면 귀에 안 걸릴 때까지 이마 쪽으로 옮겨 얹는다. lean = 기본으로 기운 각도, wide = 귀 사이에 필요한 폭(머리통 반쪽의 몇 배) */
function clearSeat(head, lean, press, wide) {
  const half = halfWidth(head),
    to = (tilt) => [0, Math.cos(tilt * RAD), Math.sin(tilt * RAD)],
    free = (tilt) => between(head, to(tilt)) / half,
    brow = browOf(head),
    seat = (tilt) => {
      const own = mix(lean, tilt, 0.35); // 자리만 옮기고 관은 되도록 곧게 세운다
      return seatOf(head, own, press, head.reach(to(tilt)) * Math.sin((tilt - own) * RAD));
    },
    clear = (s) => s.point(0, half * 0.5, s.height(0, half * 0.5))[1] > brow;
  let best = lean;
  for (let tilt = lean; tilt <= FORWARD && free(best) < wide && clear(seat(tilt)); tilt += 4) if (free(tilt) > free(best)) best = tilt;
  return { ...seat(best), room: between(head, to(best)) };
}

/** 정자관이 앉는 자리와 바닥의 반지름(옆 rx, 앞뒤 rz) */
export function crownSeat(head, { lean = head.earUp ? 20 : 6, press = head.earUp ? 0.7 : 0.4 }) {
  const seat = clearSeat(head, lean, press, 0.78),
    half = halfWidth(head),
    brow = browOf(head),
    least = 0.55 * half,
    clear = (s, rx) => [-0.9, -0.45, 0, 0.45, 0.9].every((a) => {
      const [x, z] = [Math.sin(a) * rx, Math.cos(a) * rx * DEEP];
      return s.point(x, z, s.height(x, z))[1] > brow;
    });
  // 이마가 짧고 넓은 머리(퍼그)에서는 앞 가장자리가 눈까지 내려온다. 눈썹 위로 올라올 때까지 뒤로 물리고, 그래도 안 되면 줄인다
  for (let rx = Math.max(least, Math.min(0.8 * half, seat.room * 1.05)); ; rx *= 0.92)
    for (let back = 0; back <= 0.4; back += 0.05) {
      const s = back ? seatOf(head, seat.lean, press, seat.ahead - back * half) : seat;
      if (clear(s, rx) || (rx < least && back > 0.35)) return { seat: s, rx, rz: rx * DEEP };
    }
}

/** 턱 밑으로 두르는 끈의 자리. from = 모자에 붙은 자리의 방향(왼쪽) */
export function chinLine(head, from, press, chin = [0, -0.96, 0.2], n = 28) {
  const start = Math.atan2(Math.hypot(from[0]), from[1]),
    z0 = from[2] / Math.hypot(from[0], from[1]);
  const ways = Array.from({ length: n * 2 + 1 }, (_, i) => {
    const side = i <= n ? 1 : -1,
      t = i <= n ? i / n : 2 - i / n,
      a = mix(start, Math.PI, t),
      z = mix(z0, chin[2] / -chin[1], smooth(0, 1, t));
    return unit([side * Math.sin(a), Math.cos(a), z]);
  });
  // 끈은 팽팽해서 오목한 곳을 건너간다
  let far = ways.map((way) => head.reach(way) + Math.min(head.coat(way) * press, STRAP * head.scale) + 0.0012);
  for (let t = 0; t < 60; t++) far = far.map((d, i) => (i && i < far.length - 1 ? Math.max(d, (far[i - 1] + far[i + 1]) / 2) : d));
  return ways.map((way, i) => ({ way, at: add(head.middle, way, far[i]) }));
}

/** 고깔모자 */
export function* makeCone(head, item, kit) {
  const { lean = head.earUp ? 24 : 14, share = 0.62, tall = 1.6, tip = 0.24, press = 0.45, pompom, trim } = item,
    seat = seatOf(head, lean, press),
    r = Math.max(0.53 * halfWidth(head), Math.min(share * halfWidth(head), between(head, seat.up) * 1.02)),
    N = 72,
    rim = Array.from({ length: N }, (_, i) => {
      const a = (i / N) * 2 * Math.PI;
      return seat.height(Math.sin(a) * r, Math.cos(a) * r);
    }),
    level = rim.reduce((s, h) => s + h, 0) / N,
    low = (u) => mix(level, rim[Math.round(((u + 0.5) % 1) * N) % N], 0.9) - 0.0015,
    at = (u, v, inner = 0) => {
      const a = (u - 0.5) * 2 * Math.PI, // u 0.5가 앞
        rr = r * mix(tip, 1, v) * (1 + 0.035 * Math.sin(v * Math.PI)) - inner,
        h = mix(level + r * tall, low(u), v);
      return seat.point(Math.sin(a) * rr, Math.cos(a) * rr, h);
    },
    out = [];
  const print = item.texture ? kit.image(item.texture) : null,
    outside = cloth(kit, { map: print, color: print ? "#ffffff" : item.colorCode, bump: item.bump ?? "weave.webp", bumpScale: item.bumpScale ?? 0.9, roughness: item.rough ?? 0.9 });
  if (outside.bumpMap) outside.bumpMap.repeat.set(5, 2.2);
  const body = sheet(N, 14, (u, v) => at(u, v), { around: true, uvAt: (u, v) => [u, 1 - v] });
  out.push({ mesh: new THREE.Mesh(body, outside), cover: true });
  out.push({ mesh: new THREE.Mesh(sheet(N, 6, (u, v) => at(u, v, 0.0012), { around: true }), cloth(kit, { color: "#4b4d52" })) });
  const loop = Array.from({ length: N }, (_, i) => at(i / N, 1)),
    outs = loop.map((p) => unit(sub(p, seat.point(0, 0, level))));
  if (trim) out.push({ mesh: new THREE.Mesh(yield* tufts(fringe(loop.map((p, i) => add(p, outs[i], trim.r * r * 0.35)), outs, trim.r * r, 5200), 0.0007, trim.colors, { bend: 0.8 }), fluff()) });
  else if (!item.letters) out.push({ mesh: new THREE.Mesh(cord(even(loop, 0.002), 0.0009, { closed: true, sides: 6 }), cloth(kit, { color: item.edge ?? "#5a5c60" })) });
  if (pompom) {
    const R = pompom.r * r,
      c = seat.point(0, 0, level + r * tall + R * 0.72);
    out.push({ mesh: new THREE.Mesh(yield* tufts(ball(c, R, pompom.count, 0.4, pompom.rough), pompom.wide * R, pompom.colors, { bend: pompom.bend ?? 0.25 }), fluff()) });
    out.push({ mesh: new THREE.Mesh(new THREE.SphereGeometry(R * 0.62, 20, 14).translate(...c), new THREE.MeshStandardMaterial({ color: pompom.colors[0], roughness: 1 })) });
  }
  if (item.letters) out.push(...makeRibbons(seat, { r, level, high: r * tall, at }, item, kit));
  if (item.pearls) {
    const dots = [];
    for (const [v, n, turn] of [[0.2, 4, 0.1], [0.38, 6, 0.3], [0.56, 7, 0.05], [0.74, 9, 0.2], [0.88, 10, 0.4]])
      for (let i = 0; i < n; i++) dots.push(new THREE.SphereGeometry(r * 0.034, 8, 6).translate(...at((i + turn) / n % 1, v, -r * 0.012)));
    out.push(...dots.map((g) => ({ mesh: new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: "#fbf3ea", roughness: 0.25, clearcoat: 0.6 })) })));
  }
  const from = unit(sub(seat.point(r * 0.96, r * 0.1, level), head.middle));
  out.push(strap(head, from, item.strap ?? {}, kit));
  return out;
}

const fluff = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 1.15 });

/** 턱끈. ribbon이면 납작한 리본을 턱 밑에서 나비로 묶는다 */
function strap(head, from, { color = "#55565b", r = 0.0011, press = 0.5, ribbon = 0 }, kit) {
  const line = chinLine(head, from, press, ribbon ? [0, -0.93, 0.36] : undefined),
    points = line.map((q) => q.at),
    outs = line.map((q) => q.way),
    skin = cloth(kit, { color });
  if (!ribbon) return { mesh: new THREE.Mesh(cord(points, r), skin), line: points, wide: r };
  const g = new THREE.Group();
  g.add(new THREE.Mesh(band(points, outs, ribbon), skin));
  g.add(...bow(head, ribbon, press).map((shape) => new THREE.Mesh(shape, skin)));
  return { mesh: g, line: points, wide: ribbon / 2 };
}

function bow(head, wide, press) {
  const s = Math.max(0.75, Math.min(1.3, head.scale)),
    at = head.on([0, -0.93, 0.36], Math.max(press, 0.9), 0.003),
    out = unit([0, -0.35, 0.94]);
  const loop = (side) => {
    const pts = Array.from({ length: 17 }, (_, i) => {
      const t = (i / 16) * 2 * Math.PI,
        x = (1 - Math.cos(t)) * 0.5 * 0.021 * s,
        y = Math.sin(t) * 0.0065 * s;
      return add(at, [side * x, y - x * 0.25, 0.002 + Math.sin(t / 2) * 0.004]);
    });
    return band(pts, pts.map((_, i) => unit([side * -Math.sin((i / 16) * 2 * Math.PI) * 0.6, Math.cos((i / 16) * 2 * Math.PI), 0.25])), wide * 0.9);
  };
  const tail = (side) => {
    const pts = Array.from({ length: 12 }, (_, i) => {
      const t = i / 11;
      return add(at, [side * (0.004 + 0.012 * t + 0.002 * Math.sin(t * 6)) * s, -0.036 * t * s, 0.004 + 0.004 * Math.sin(t * 5 + side)]);
    });
    return band(pts, pts.map(() => out), wide * 0.9);
  };
  return [loop(1), loop(-1), tail(1), tail(-1), new THREE.SphereGeometry(wide * 0.62, 12, 10).scale(1, 0.9, 0.7).translate(...add(at, [0, 0, 0.004]))];
}

/**
 * 귀는 모자를 뚫고 나온다. 접힌 귀의 앞 테두리나 귀뿌리의 혹처럼 따로 비집고 나오는 작은 조각은 천이 덮고 넘어가게 한다.
 * @param cap (방향) => 천까지의 거리. 천이 없으면 0
 * 뒤로 젖힌 귀는 오목한 귓속까지 천이 덮지 않게 그 자리를 오려 낸다. 선 귀는 귀 구멍이 따로 있어서 손대지 않는다.
 * @returns { lift: (방향) => 천을 더 띄울 거리(m), cut: (방향) => 0.5보다 크면 오려 낼 자리 }
 */
function earBumps(head, cap) {
  const tall = FINE / 2,
    raised = new Float32Array(FINE * tall),
    group = new Int32Array(FINE * tall),
    groups = [];
  for (let k = 0; k < raised.length && !head.earUp; k++) {
    if (!head.peak[k]) continue;
    const base = cap(wayOf(((k % FINE) + 0.5) / FINE, (Math.floor(k / FINE) + 0.5) / tall));
    if (base) raised[k] = Math.max(0, head.peak[k] + 0.001 * head.scale - base);
  }
  for (let k = 0; k < raised.length; k++) {
    if (!raised[k] || group[k]) continue;
    const own = [k];
    group[k] = groups.length + 1;
    for (let n = 0; n < own.length; n++)
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const i = ((own[n] % FINE) + a + FINE) % FINE,
          j = Math.floor(own[n] / FINE) + b,
          q = j * FINE + i;
        if (j >= 0 && j < tall && raised[q] && !group[q]) own.push(((group[q] = group[k]), q));
      }
    groups.push(own);
  }
  // 한쪽에서 가장 높이 솟은 덩어리가 귀다. 나머지만 덮는다
  const lift = new Float32Array(FINE * tall);
  let cut = new Float32Array(FINE * tall);
  for (const side of [0, 1]) {
    const top = (g) => g.reduce((most, k) => Math.max(most, raised[k]), 0),
      own = groups.filter((g) => (g[0] % FINE >= tall ? 1 : 0) === side).sort((a, b) => top(b) - top(a));
    if (own.length && top(own[0]) > COVERED * head.scale) for (const k of own.shift()) cut[k] = 1;
    for (const g of own) for (const k of g) lift[k] = Math.min(raised[k], COVERED * head.scale);
  }
  // 귀의 둘레를 넓혔다가 되돌리면 오목한 귓속이 메워진다. 한 칸 더 줄여서 오린 자리가 귀 밖으로 안 보이게 한다
  for (const step of [1, 1, 1, 1, -1, -1, -1, -1, -1]) {
    const old = cut;
    cut = old.map((v, k) => {
      const j = Math.floor(k / FINE),
        near = [v, old[j * FINE + ((k + 1) % FINE)], old[j * FINE + ((k + FINE - 1) % FINE)], old[k - FINE] ?? v, old[k + FINE] ?? v];
      return step > 0 ? Math.max(...near) : Math.min(...near);
    });
  }
  for (let t = 0; t < 5; t++) {
    const old = lift.slice();
    for (let j = 1; j < tall - 1; j++)
      for (let i = 0; i < FINE; i++) {
        const k = j * FINE + i,
          [l, r] = [j * FINE + ((i + FINE - 1) % FINE), j * FINE + ((i + 1) % FINE)];
        lift[k] = Math.max(old[k], ((old[l] + old[r] + old[k - FINE] + old[k + FINE]) / 4) * 1.15, Math.max(old[l], old[r], old[k - FINE], old[k + FINE]) * 0.62);
      }
  }
  const reader = (map) => (way) => {
    const [u, v] = spot(way),
      x = u * FINE - 0.5,
      y = Math.min(tall - 1.001, Math.max(0, v * tall - 0.5)),
      i = Math.floor(x),
      j = Math.floor(y),
      at = (a, b) => map[b * FINE + ((a + FINE) % FINE)];
    return mix(mix(at(i, j), at(i + 1, j), x - i), mix(at(i, j + 1), at(i + 1, j + 1), x - i), y - j);
  };
  return { lift: reader(lift), cut: reader(cut) };
}

/** 귀 구멍이 있는 챙 모자. brim.clear면 비치는 챙(썬캡)이다 */
export function makeCap(head, item, kit) {
  const { press = 0.35, brim } = item,
    thick = 0.0022 * Math.max(1, head.scale),
    half = halfWidth(head),
    [eye] = head.eyes,
    // 눈썹 높이: 눈 위 가장자리보다 조금 위
    brow = Math.min(34 * RAD, Math.max(17 * RAD, Math.atan2(eye.r * 2.3, eye.at[2] - head.middle[2]) + (item.higher ?? 0) * RAD)),
    front = Math.PI / 2 - brow,
    low = (around) => {
      const a = Math.abs(around);
      return a < Math.PI / 2 ? mix(front, item.side * RAD, smooth(0.35, 1, a / (Math.PI / 2))) : mix(item.side * RAD, item.back * RAD, smooth(0, 1, (a - Math.PI / 2) / (Math.PI / 2)));
    },
    // 귀 구멍: 귀뿌리가 머리에 붙은 모양 그대로 조금 넓힌 자리
    holes = head.ears.filter(Boolean).map(({ way, r, spots }) => ({ way, r: Math.min(r, 34 * RAD), spots })),
    strip = (item.strip ?? 0.3) * half, // 귀 구멍이 아무리 커도 가운데에 남기는 천의 반폭
    inside = (way) => {
      const around = Math.atan2(way[0], way[2]),
        down = Math.acos(Math.max(-1, Math.min(1, way[1])));
      let v = low(around) - down;
      for (const { way: ear, r, spots } of holes) {
        const away = Math.acos(Math.min(1, dot(way, ear)));
        if (away > r + 12 * RAD) continue;
        const near = spots.reduce((most, s) => Math.max(most, dot(way, s)), -1),
          off = Math.min(away - r * 0.7, Math.acos(Math.min(1, near)) - (head.earUp ? 4 : 2) * RAD),
          kept = (strip - Math.abs(way[0]) * half) / half;
        v = Math.min(v, Math.max(off, kept));
      }
      return v;
    },
    bumps = earBumps(head, (way) => (inside(way) > 0 ? head.reach(way, press) + thick : 0)),
    place = (more) => (way) => head.on(way, press, thick + more + bumps.lift(way)),
    open = (way) => Math.min(inside(way), (0.5 - bumps.cut(way)) * 0.1),
    tile = item.tile ?? 0.034, // 결 그림 한 장이 덮는 길이(m)
    uvAt = (p, way) => [p[0] / tile, (Math.atan2(way[2], way[1]) * half * 1.3) / tile],
    { cloth: body, edges } = shell(place(0), open, { uvAt }),
    grain = () => cloth(kit, { color: item.colorCode, map: item.shade ? kit.image(item.shade) : null, bump: item.bump ?? "weave.webp", bumpScale: item.bumpScale ?? 1 }),
    out = [{ mesh: new THREE.Mesh(body, grain()), cover: true }];
  out.push({ mesh: new THREE.Mesh(shell(place(-0.6 * thick), open, { uvAt }).cloth, cloth(kit, { color: item.lining ?? item.colorCode })) });
  for (const edge of edges) out.push({ mesh: new THREE.Mesh(cord(even(edge, 0.003, { soft: 4 }), item.edgeR ?? 0.0016, { closed: true }), cloth(kit, { color: item.edge ?? item.colorCode })) });

  // 챙
  const wide = brim.wide * RAD,
    long = brim.long * half,
    root = (a) => head.on(wayAt(a, low(a) - 0.02), press, thick),
    blade = (u, v) => {
      const a = (u * 2 - 1) * wide,
        k = Math.cos((u * 2 - 1) * Math.PI * 0.5),
        reach = long * Math.pow(Math.max(0, k), brim.round ?? 0.55) * v,
        ahead = unit([Math.sin(a) * (brim.spread ?? 0.75), 0, Math.max(0.25, Math.cos(a))]),
        p = add(root(a), ahead, reach);
      p[1] += reach * brim.rise - brim.bend * long * v * v * (1 - k * k) * 0.8;
      return p;
    },
    top = sheet(56, 14, blade, { uvAt: (u, v) => [((u * 2 - 1) * wide * half * 0.95) / tile, (v * long) / tile] });
  if (brim.clear) out.push({ mesh: new THREE.Mesh(top, new THREE.MeshPhysicalMaterial({ color: brim.clear, transparent: true, opacity: 0.8, roughness: 0.08, clearcoat: 1, side: THREE.DoubleSide, envMapIntensity: 0.8, depthWrite: false })), soft: true, cover: true });
  else {
    out.push({ mesh: new THREE.Mesh(top, grain()), cover: true });
    out.push({ mesh: new THREE.Mesh(sheet(56, 8, (u, v) => add(blade(u, v), [0, -1, 0], 0.0022)), cloth(kit, { color: item.lining ?? item.colorCode })) });
  }
  const tipLine = Array.from({ length: 57 }, (_, i) => add(blade(i / 56, 1), [0, -1, 0], brim.clear ? 0 : 0.0011));
  out.push({ mesh: new THREE.Mesh(cord(tipLine, brim.edgeR ?? 0.0017), cloth(kit, { color: item.edge ?? item.colorCode })) });
  const seam = Array.from({ length: 41 }, (_, i) => root(((i / 40) * 2 - 1) * wide));
  out.push({ mesh: new THREE.Mesh(cord(seam, 0.0014), cloth(kit, { color: item.edge ?? item.colorCode })) });

  if (item.patch) {
    // 이마 가운데의 와펜. 사진 속 마름모의 네 꼭짓점을 그대로 편다
    const { size, corners, texture } = item.patch,
      w = size * half,
      h = w * 0.52,
      mid = front - (h * 1.25 + 0.003) / head.reach(wayAt(0, front)),
      on = (x, y) => head.on(wayAt(x / head.reach(wayAt(0, mid)), mid - y / head.reach(wayAt(0, mid))), press, thick + 0.0014),
      [left, up, right, down] = corners,
      n = 10,
      pos = [],
      uv = [],
      index = [];
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const [a, b] = [i / n, j / n]; // 왼→위 방향이 a, 왼→아래 방향이 b
        pos.push(...on(((a + b) / 2 - 0.5) * 2 * w * 0.5 * 2 * 0.5, ((a - b) / 2) * 2 * h * 0.5));
        uv.push(...[0, 1].map((k) => mix(mix(left[k], up[k], a), mix(down[k], right[k], a), b)).map((v, k) => (k ? 1 - v : v)));
        if (i < n && j < n) index.push(j * (n + 1) + i, (j + 1) * (n + 1) + i, j * (n + 1) + i + 1, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i, (j + 1) * (n + 1) + i + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    out.push({ mesh: new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: kit.image(texture), roughness: 0.8, side: THREE.DoubleSide })) });
  }
  const from = wayAt(66 * RAD, low(66 * RAD) - 0.03);
  out.push(strap(head, from, item.strap ?? {}, kit));
  return out;
}

/** 정자관: 산 모양으로 솟은 두 겹의 검은 관 */
export function makeCrown(head, item, kit) {
  const { seat, rx, rz } = crownSeat(head, item),
    N = 120,
    base = (a) => seat.height(Math.sin(a) * rx, Math.cos(a) * rz) - 0.001,
    tier = (tall, flare, peaks, dip, grow) => (u, v) => {
      const a = (u - 0.5) * 2 * Math.PI,
        near = peaks.reduce((s, [p, h]) => {
          const d = Math.abs(((a - p + Math.PI * 3) % (2 * Math.PI)) - Math.PI);
          return Math.max(s, h - dip * Math.pow(Math.min(1, d / 0.62), 0.62));
        }, 1 - dip),
        h = tall * near * v,
        k = 1 + flare * v * (1 + grow * Math.abs(Math.sin(a)));
      return seat.point(Math.sin(a) * rx * k, Math.cos(a) * rz * k, mix(base(a), seat.height(0, 0), 0.15 * v) + h * rx);
    },
    ink = () => cloth(kit, { color: item.colorCode, bump: "weave.webp", bumpScale: 0.7, roughness: 0.72, transparent: true, opacity: 0.97 }),
    D = Math.PI / 180,
    inner = tier(1.05, 0.2, [[0, 1], [58 * D, 1.02], [-58 * D, 1.02], [122 * D, 1.02], [-122 * D, 1.02], [Math.PI, 1]], 0.27, 0.4),
    outer = tier(0.6, 0.34, [[0, 0.86], [84 * D, 1.12], [-84 * D, 1.12], [Math.PI, 0.86]], 0.36, 0.9),
    out = [];
  for (const [wall, cover] of [[inner, true], [outer, false]]) {
    const grain = ink();
    grain.bumpMap.repeat.set(9, 2);
    out.push({ mesh: new THREE.Mesh(sheet(N, 12, wall, { around: true }), grain), cover, steep: cover });
    out.push({ mesh: new THREE.Mesh(cord(Array.from({ length: N }, (_, i) => wall(i / N, 1)), 0.0007, { closed: true, sides: 6 }), cloth(kit, { color: "#0c0d10", roughness: 0.6 })) });
  }
  // 속을 막는 윗면(털이 위로 보이지 않게)
  out.push({ mesh: new THREE.Mesh(sheet(48, 6, (u, v) => { const p = inner(u, 0.42), c = seat.point(0, 0, seat.height(0, 0) + rx * 0.5); return c.map((x, k) => mix(x, p[k], v)); }), cloth(kit, { color: "#101116" })), cover: true });
  const from = unit(sub(seat.point(rx * 0.97, rz * 0.15, seat.height(rx, 0)), head.middle));
  out.push(strap(head, from, item.strap ?? { color: "#141416", r: 0.0013 }, kit));
  return out;
}
export { cross };
