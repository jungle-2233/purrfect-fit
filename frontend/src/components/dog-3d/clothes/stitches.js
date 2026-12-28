// 박음질: 실 한 땀마다 옷감 위로 조금 튀어나온 작은 조각을 놓는다. 땀은 옷감의 세모칸에 붙어 있어서 옷이 움직여도 떨어지지 않는다.
import * as THREE from "three";
import { clamp } from "./grid.js";
import { minus } from "./surface.js";
import { rgb } from "./trims.js";

const EVERY = 0.0036; // 땀 사이의 거리(m)
const FILLED = 0.72; // 그 가운데 실이 보이는 몫. 나머지는 옷감 속으로 들어간다
const MOST = 3600; // 한 벌에 놓는 땀의 수. 넘으면 간격을 넓힌다
const SUNK = 0.9; // 실이 당겨 옷감이 눌린 자리의 밝기
const EDGE = 0.002; // 앞다리 구멍에 이보다 가까우면 놓지 않는다(m)

/** 옷감의 실이 겉으로 보이지 않는 결. 뜨개옷은 코를 이어 마무리한다 */
const LINKED = /^(knit|cable)$/;

/** 옷감에 맞는 기본 박음질. 상품에 material.stitch가 적혀 있으면 그 값으로 덮는다. null이면 박음질이 없다 */
export function stitchOf({ stitch, weave }) {
  if (stitch === null || (!stitch && LINKED.test(weave))) return null;
  return { lines: 1, everyMm: EVERY * 1000, ...stitch };
}

/** 한 줄로 박을 길을 나란한 두 줄로 늘린다. rows = 줄마다 옮길 칸 수 */
export const sideBySide = (path, count, shift) =>
  Array.from({ length: count }, (_, k) => path.map((at, n) => at && [at[0] - shift(n) * k, at[1]]));

/** 조각의 (줄, 칸)에 있는 세모칸. ids = 점 셋, b·c = 둘째와 셋째 점의 몫. pack.js가 네모칸을 나누는 방법과 같다 */
function seatAt({ first, cols, rows }, row, col) {
  const i = clamp(Math.floor(row), 0, rows - 2),
    j = clamp(Math.floor(col), 0, cols - 2),
    [v, u] = [row - i, col - j],
    a = first + i * cols + j;
  return u + v <= 1
    ? { ids: [a, a + 1, a + cols], b: u, c: v }
    : { ids: [a + cols + 1, a + cols, a + 1], b: 1 - u, c: 1 - v };
}

/**
 * 조각들에 적힌 길(part.sewn)을 따라 땀을 놓는다.
 * @param sewn pack.js가 묶은 옷, parts = 그 조각들. part.sewn = [[줄, 칸], ...]의 목록이고 null에서 길이 끊긴다
 * @param look stitchOf의 결과. color가 없으면 옷감 색을 따라간다
 * @returns 땀마다 하나씩 그리는 geometry. 땀이 없으면 null
 */
export function makeStitches(sewn, parts, look) {
  if (!look) return null;
  const lines = [];
  let first = 0;
  for (const part of parts) {
    for (const path of part.sewn ?? [])
      lines.push(...measure(sewn, { first, cols: part.cols, rows: part.rows }, path));
    first += part.pos.length / 3;
  }
  const long = lines.reduce((sum, { far }) => sum + far.at(-1), 0),
    every = Math.max(look.everyMm / 1000, long / MOST),
    list = lines.flatMap((line) => along(sewn, line, every));
  if (!list.length) return null;
  for (const v of new Set(list.flatMap(({ ids }) => ids))) sewn.edge[v * 2] *= SUNK;
  return toGeometry(sewn, list, look.color ? [...rgb(look.color), 1] : null);
}

/** 길을 끊긴 곳마다 나누고 길이를 잰다 */
function measure({ pos }, grid, path) {
  const out = [];
  let line = null;
  for (const at of path) {
    if (!at) {
      line = null;
      continue;
    }
    const p = pointOf(pos, seatAt(grid, ...at));
    if (!line) out.push((line = { grid, at: [], p: [], far: [] }));
    line.far.push(line.far.length ? line.far.at(-1) + Math.hypot(...minus(p, line.p.at(-1))) : 0);
    line.at.push(at);
    line.p.push(p);
  }
  return out.filter(({ at, far }) => at.length > 1 && far.at(-1) > EVERY);
}

const pointOf = (pos, { ids: [i, j, k], b, c }) =>
  [0, 1, 2].map((n) => pos[i * 3 + n] * (1 - b - c) + pos[j * 3 + n] * b + pos[k * 3 + n] * c);

/** 길을 따라 같은 간격으로 땀을 놓는다 */
function along({ pos, edge }, { grid, at, far }, every) {
  const long = far.at(-1),
    count = Math.max(1, Math.round(long / every)),
    step = long / count,
    half = (step * FILLED) / 2,
    out = [];
  let n = 1;
  const on = (d) => {
    while (n < far.length - 1 && far[n] < d) n++;
    while (n > 1 && far[n - 1] > d) n--;
    const t = clamp((d - far[n - 1]) / (far[n] - far[n - 1] || 1), 0, 1);
    return [0, 1].map((k) => at[n - 1][k] + (at[n][k] - at[n - 1][k]) * t);
  };
  for (let k = 0; k < count; k++) {
    const mid = (k + 0.5) * step,
      seat = seatAt(grid, ...on(mid)),
      [from, to] = [mid - half, mid + half].map((d) => pointOf(pos, seatAt(grid, ...on(d)))),
      way = lay(pos, seat.ids, minus(to, from));
    if (!way || seat.ids.some((v) => edge[v * 2 + 1] < EDGE)) continue;
    out.push({ ...seat, way });
  }
  return out;
}

/** 방향 d를 세모칸의 두 변으로 나타낸다. 그러면 옷감이 휘거나 늘어날 때 땀도 같이 돈다. 칸이 너무 납작하면 null */
function lay(pos, [i, j, k], d) {
  const at = (v) => pos.subarray(v * 3, v * 3 + 3),
    [e, f] = [minus(at(j), at(i)), minus(at(k), at(i))],
    [ee, ef, ff, ed, fd] = [dot(e, e), dot(e, f), dot(f, f), dot(e, d), dot(f, d)],
    det = ee * ff - ef * ef;
  if (det < ee * ff * 1e-3) return null;
  return [(ed * ff - fd * ef) / det / 2, (fd * ee - ed * ef) / det / 2];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 땀 하나의 모양: [길이 방향 -1~1, 옆 -1~1, 높이 0~1]. 양 끝은 옷감 속으로 들어간다 */
const ALONG = [
  [-1, 0.62, -0.5],
  [-0.72, 1, 0.8],
  [0.72, 1, 0.8],
  [1, 0.62, -0.5],
];
const ACROSS = [
  [-1, -0.35],
  [-0.62, 0.72],
  [0, 1],
  [0.62, 0.72],
  [1, -0.35],
];

function toGeometry({ pos, nor, bone, wgt, uv, tint }, list, dye) {
  const shape = [],
    index = [];
  ALONG.forEach(([x, wide, high], i) =>
    ACROSS.forEach(([y, up], j) => {
      shape.push(x, y * wide, high < 0 ? high : high * up);
      if (i && j) {
        const v = i * ACROSS.length + j;
        index.push(v - ACROSS.length - 1, v - 1, v, v - ACROSS.length - 1, v, v - ACROSS.length);
      }
    }),
  );
  const geometry = new THREE.InstancedBufferGeometry().setIndex(index);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(shape, 3));
  const put = (name, size, read) =>
    geometry.setAttribute(
      name,
      new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(read)), size),
    );
  ["A", "B", "C"].forEach((corner, k) => {
    put(`at${corner}`, 4, ({ ids: { [k]: v } }) => [...pos.subarray(v * 3, v * 3 + 3), wgt[v * 3 + 2]]);
    // 뼈 번호 셋은 한 칸에 묶는다. 점 하나에 넘길 수 있는 값이 16묶음뿐이다
    put(`nor${corner}`, 4, ({ ids: { [k]: v } }) => [
      ...nor.subarray(v * 3, v * 3 + 3),
      bone[v * 4] + bone[v * 4 + 1] * 128 + bone[v * 4 + 2] * 16384,
    ]);
  });
  put("aGrip", 4, ({ ids: [i, j] }) => [wgt[i * 3], wgt[i * 3 + 1], wgt[j * 3], wgt[j * 3 + 1]]);
  put("aSeat", 4, ({ ids: [, , k], b, c }) => [wgt[k * 3], wgt[k * 3 + 1], b, c]);
  put("aWay", 2, ({ way }) => way);
  put("aIds", 3, ({ ids }) => ids);
  // 실의 색: 정해져 있으면 그 색, 색을 칠한 부품이면 부품의 색, 아니면 그 자리의 옷감 색
  put(
    "aDye",
    4,
    ({ ids: [v] }) =>
      dye ??
      (tint[v * 4 + 3] > 0.25 ? [...tint.subarray(v * 4, v * 4 + 3), 0.5] : [uv[v * 2], uv[v * 2 + 1], 0, 0]),
  );
  geometry.instanceCount = list.length;
  return geometry;
}

/** @param posed 옷감의 점을 지금 자세로 옮기는 셰이더 함수(cloth-shader.js) */
export const stitchVert = (posed) => /* glsl */ `
in vec4 atA, atB, atC, norA, norB, norC, aGrip, aSeat, aDye; in vec3 aIds; in vec2 aWay; out vec3 vN, vC, vP; out vec2 vS;
uniform sampler2D uCloth; uniform float uPixel; uniform float uThread;
${posed}
vec3 bones(float all) { return vec3(mod(all, 128.), mod(floor(all / 128.), 128.), floor(all / 16384.)); }
void main() {
  vec3 pa, pb, pc, na, nb, nc;
  posed(int(aIds.x + .5), atA.xyz, norA.xyz, bones(norA.w), aGrip.xy, atA.w, 0., pa, na); posed(int(aIds.y + .5), atB.xyz, norB.xyz, bones(norB.w), aGrip.zw, atB.w, 0., pb, nb); posed(int(aIds.z + .5), atC.xyz, norC.xyz, bones(norC.w), aSeat.xy, atC.w, 0., pc, nc);
  vec3 e = pb - pa, f = pc - pa, p = pa + e * aSeat.z + f * aSeat.w, N = normalize(mix(mix(na, nb, aSeat.z), nc, aSeat.w)), T = e * aWay.x + f * aWay.y, V = cameraPosition - p; float far = length(V);
  N = normalize(N - T * dot(N, T) / max(dot(T, T), 1e-12)); vec3 S = normalize(cross(N, T) + 1e-9);
  float tilt = (fract(sin(aIds.x * 12.9898 + aSeat.z * 78.233) * 43758.5453) - .5) * .22, wide = max(uThread, uPixel * far * .5), high = uThread * 1.15;   // 멀리서는 깜빡이지 않게 조금 굵게 그린다
  vec3 way = T + S * length(T) * tilt; p += way * position.x + S * position.y * wide + N * position.z * high;
  vN = normalize(N * (.35 + max(position.z, 0.)) + S * position.y * .9 + normalize(T + 1e-9) * position.x * step(.9, abs(position.x)) * .5); vP = p; vS = vec2(position.x * length(T) / uThread, position.y);
  // 실은 옷감보다 조금 밝고, 흰 옷에서는 조금 어둡다
  vec3 c = aDye.a > .25 ? aDye.rgb * aDye.rgb : textureLod(uCloth, aDye.xy, 2.).rgb * textureLod(uCloth, aDye.xy, 2.).rgb; float l = dot(c, vec3(.3, .6, .1)); vC = aDye.a > .75 ? c : l > .45 ? c * .8 : c * 1.25 + .045;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); if (dot(N, V) < 0.) gl_Position = vec4(2., 2., 2., 1.);   // 옷 건너편의 땀은 그리지 않는다
}`;
export const STITCH_FRAG = /* glsl */ `
in vec3 vN, vC, vP; in vec2 vS; out vec4 o;
void main() {
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP); float turn = fract(vS.x * .9 + vS.y * .35), ply = smoothstep(0., .3, turn) * smoothstep(1., .7, turn), side = 1. - vS.y * vS.y;   // 두 가닥으로 꼰 실
  o = vec4(tone(shade(vC * mix(.78, 1.06, ply), N, V, mix(.45, 1., side), lit(vP + N * .008 + uSun * .004, vec2(0.)) * .95)), 1.);
}`;
