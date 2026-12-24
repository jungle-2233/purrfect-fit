// 옷을 강아지 몸에 맞춰 입혀요. 사이즈를 누를 때마다 옷 치수로 다시 계산해요.
//
// 좌표: X = 강아지 앞쪽, Y = 강아지 왼쪽, Z = 위쪽.
// 몸통 위의 한 점은 (s, a)로 나타내요. s = 엉덩이에서 목으로 가는 거리, a = 등에서 배로 도는 각도.
import * as THREE from "three";
import { SplatMesh } from "@sparkjsdev/spark";

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const CLOTH = 0.012; // 천 두께
const ROWS = 110;    // 옷을 목에서 밑단까지 나눈 칸
const COLS = 256;    // 옷을 한 바퀴 돌며 나눈 칸
const CHEST_PART = 0.55; // 옷 둘레의 55%는 가슴 치수, 45%는 그 자리의 몸 모양을 따라가요.

const LOGO = 0.8;
const WRAP = 1.42; // 사진에 보이는 폭의 1.42배가 한 바퀴예요. 나머지(배 쪽)는 사진 옆면을 뒤집어 이어요.

/** prepare.py가 만든 .fit.json을 계산하기 쉬운 모양으로 바꿔요. */
export function readBody(fit) {
  const { bend, start, midY, midZ, s0, ds, angles } = fit;
  const step = TAU / angles;
  const hull = fit.radius.map((row) => wrapAround(row, step)); // 천은 움푹한 곳을 건너뛰어요.

  function at(rows, s, a) {
    const i = clamp((s - s0) / ds, 0, rows.length - 1.001);
    const j = (((a / step) % angles) + angles) % angles;
    const i0 = Math.floor(i), j0 = Math.floor(j) % angles, j1 = (j0 + 1) % angles;
    const row = (r) => mix(r[j0], r[j1], j - Math.floor(j));
    return mix(row(rows[i0]), row(rows[i0 + 1]), i - i0);
  }
  /** 몸통 위의 점 → 강아지 좌표 */
  function point(s, a, r, out = new THREE.Vector3()) {
    const t = Math.max(s, 0) / bend;
    const u = r * Math.cos(a);
    return out.set(
      start + Math.min(s, 0) + bend * Math.sin(t) - u * Math.sin(t),
      midY + r * Math.sin(a),
      midZ + bend * (1 - Math.cos(t)) + u * Math.cos(t),
    );
  }
  /** 강아지 좌표 → 몸통 위의 점 [s, a, r] */
  function locate(x, y, z) {
    const dx = x - start, dz = bend - (z - midZ); // 목이 꺾이는 중심에서 본 위치
    const t = dx > 0 && dz > 0 ? Math.atan2(dx, dz) : 0;
    const u = dx > 0 && dz > 0 ? bend - Math.hypot(dx, dz) : z - midZ;
    return [t > 0 ? t * bend : dx, Math.atan2(y - midY, u), Math.hypot(u, y - midY)];
  }
  return {
    ...fit, point, locate,
    skin: (s, a) => at(fit.radius, s, a),
    hull: (s, a) => at(hull, s, a),
    legs: fit.legs.map((leg) => ({ ...leg, y: leg.y + midY })),
  };
}

function wrapAround(row, step) {
  const pts = row.map((r, j) => [r * Math.cos(j * step), r * Math.sin(j * step)]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const half = (list) => {
    const h = [];
    for (const p of list) {
      while (h.length > 1) {
        const [a, b] = h.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(p);
    }
    return h.slice(0, -1);
  };
  const ring = [...half(pts), ...half([...pts].reverse())];
  return row.map((r, j) => {
    const c = Math.cos(j * step), s = Math.sin(j * step);
    let best = r;
    ring.forEach((p, i) => { // 중심에서 쏜 선이 테두리와 만나는 곳
      const q = ring[(i + 1) % ring.length];
      const ex = q[0] - p[0], ey = q[1] - p[1];
      const det = c * ey - s * ex;
      if (Math.abs(det) < 1e-9) return;
      const t = (p[0] * ey - p[1] * ex) / det;
      const k = (p[0] * s - p[1] * c) / det;
      if (t > 0 && k >= -1e-6 && k <= 1 + 1e-6) best = Math.max(best, t);
    });
    return best;
  });
}

function around(radius) {
  let sum = 0, px = radius(0), py = 0;
  for (let j = 1; j <= 96; j++) {
    const a = (j / 96) * TAU, r = radius(a);
    const x = r * Math.cos(a), y = r * Math.sin(a);
    sum += Math.hypot(x - px, y - py);
    px = x; py = y;
  }
  return sum;
}

/**
 * 옷 모양을 정해요. 강아지 3D는 진짜 cm를 모르기 때문에 "옷 치수 ÷ 강아지 치수" 비율로 맞춰요.
 * 예: 가슴 34cm 강아지에게 30cm 옷 → 이 강아지 가슴둘레의 88%인 옷
 */
export function shapeGarment(body, dog, size) {
  const chest = size.chest / dog.chest;
  const neck = size.neck ? size.neck / dog.neck : chest; // 목 치수가 없으면 가슴 비율로 그려요.
  const back = size.back / dog.back;
  const collar = body.neck - 0.012;
  const bodyChest = around((a) => body.hull(body.chest, a));
  const bodyNeck = around((a) => body.hull(body.neck, a));
  const rump = body.tail + 0.02; // 이보다 뒤는 엉덩이 끝이라 옷을 곧게 이어요.

  // 밑단 위치: 목에서 꼬리까지의 길이 × 비율. 옆과 배 쪽은 짧아져요.
  const length = (collar - body.tail) * back;
  function hem(a) {
    const f = Math.abs(((a + Math.PI) % TAU + TAU) % TAU - Math.PI);
    const part = 1 - 0.09 * smooth(0.9, 1.6, f) - 0.3 * smooth(1.45, 2.6, f);
    const free = collar - length * part;
    const stop = body.tail + 0.03; // 꼬리가 서 있어서 등 가운데는 더 내려가지 못해요.
    return free < stop ? mix(stop, free, smooth(0.25, 0.95, f)) : free;
  }

  function target(s) { // 이 자리에서 옷의 둘레
    const here = around((a) => body.hull(Math.max(s, rump), a));
    const trunk = chest * (CHEST_PART * bodyChest + (1 - CHEST_PART) * here);
    return mix(trunk, neck * bodyNeck, smooth(body.chest + 0.03, collar, s));
  }

  // 남는 천은 등에는 거의 없고, 무게 때문에 옆구리와 배 쪽에 모여요.
  const cache = new Map();
  function ring(s) {
    const key = Math.round(s * 500);
    if (cache.has(key)) return cache.get(key);
    const at = Math.max(s, rump);
    const want = target(s);
    const snug = (a) => body.hull(at, a) + CLOTH;
    const tight = want / around(snug);
    let shape = (a) => snug(a) * tight;
    let slack = 0;
    if (tight > 1) {
      const loose = (k) => (a) => {
        const f = (1 - Math.cos(a)) / 2;
        return snug(a) + k * (f ** 0.8 + 0.16 * Math.sin(a) ** 2 * Math.sin(5 * a + 9 * s) + 0.05);
      };
      let low = 0, high = 0.4;
      for (let i = 0; i < 16; i++) {
        const m = (low + high) / 2;
        if (around(loose(m)) < want) low = m; else high = m;
      }
      slack = low;
      shape = loose(low);
    }
    const result = { shape, tight, slack };
    cache.set(key, result);
    return result;
  }
  function radius(s, a) { // 이웃한 두 줄 사이를 이어서 매끈하게
    const k = Math.floor(s * 500) / 500;
    return mix(ring(k).shape(a), ring(k + 0.002).shape(a), (s - k) * 500);
  }

  // 앞다리 구멍: 다리를 감싸는 둥근 기둥과 만나는 곳을 도려내요.
  const grow = clamp(chest, 0.92, 1.25);
  const holes = body.legs.map((leg) => ({ x: leg.x, y: leg.y, r: leg.r * 1.18 * grow, top: body.midZ - 0.1 * grow }));
  function hole(p) {
    return Math.min(...holes.map((h) => Math.hypot(p.x - h.x, p.y - h.y, Math.max(0, p.z - h.top)) - h.r));
  }
  // 작은 옷은 가슴이 당겨서 가로 주름이 생겨요.
  const strain = clamp((1 - chest) / 0.12, 0, 1.3);
  function pull(s, a) {
    if (!strain) return 0;
    const f = Math.abs(a);
    const where = smooth(-0.2, -0.05, s) * (1 - smooth(0.16, 0.24, s)) * smooth(0.1, 0.8, f) * (1 - smooth(1.7, 2.3, f));
    return strain * where * 0.0026 * (Math.sin((s + 0.03 * Math.sin(2 * f)) * 130) * 0.6 + Math.sin((s - 0.05 * f) * 83 + 1) * 0.6);
  }
  return { pull, collar, hem, radius, ring, hole, holes, chest, neck, back, collarWide: 0.062, bodyChest };
}

/** 정한 모양대로 천, 안감, 뽀글이 테두리를 만들어요. */
export function buildGarment(body, form, look) {
  const group = new THREE.Group();
  const trash = [];
  const add = (geometry, material) => {
    trash.push(geometry, material);
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    return mesh;
  };

  const picture = drawCloth(look, form);
  trash.push(picture);

  // 천
  const pos = [], uv = [], color = [], index = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= ROWS; i++) {
    const v = i / ROWS;
    const ringAt = [];
    for (let j = 0; j <= COLS; j++) {
      const a = (j / COLS) * TAU - Math.PI;
      const s = mix(form.collar, form.hem(a), v);
      let r = form.radius(s, a);
      // 밑단은 고무줄로 오므려서 주름이 져요.
      const gather = smooth(0.8, 1, v);
      r += gather * (0.0045 * Math.sin(a * 17) - 0.007);
      r += form.pull(s, a);
      body.point(s, a, r, p);
      pos.push(p.x, p.y, p.z);
      const cut = clamp(0.5 + form.hole(p) / 0.012, 0, 1);
      color.push(1, 1, 1, cut);
      ringAt.push(p.clone());
    }
    // 천 그림의 가로는 각도가 아니라 실제 둘레 길이로 나눠야 무늬가 안 늘어나요.
    let sum = 0;
    const far = ringAt.map((q, j) => (sum += j ? q.distanceTo(ringAt[j - 1]) : 0));
    const mid = far[COLS / 2];
    far.forEach((d) => uv.push(0.5 - ((d - mid) / sum) * WRAP, 1 - v));
  }
  for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) {
    const k = i * (COLS + 1) + j;
    index.push(k, k + 1, k + COLS + 1, k + 1, k + COLS + 2, k + COLS + 1);
  }
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  cloth.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  cloth.setAttribute("color", new THREE.Float32BufferAttribute(color, 4));
  cloth.setIndex(index);
  cloth.computeVertexNormals();
  closeSeam(cloth);
  add(cloth, new THREE.MeshStandardMaterial({
    map: picture, bumpMap: picture, bumpScale: 2.2, roughness: 0.92, vertexColors: true, alphaTest: 0.5, side: THREE.FrontSide,
  }));
  const inside = cloth.clone();
  const n = cloth.attributes.normal, q = inside.attributes.position;
  for (let i = 0; i < q.count; i++) q.setXYZ(i, q.getX(i) - n.getX(i) * CLOTH * 0.6, q.getY(i) - n.getY(i) * CLOTH * 0.6, q.getZ(i) - n.getZ(i) * CLOTH * 0.6);
  add(inside, new THREE.MeshStandardMaterial({ map: look.boaWide, color: 0xb9ab97, roughness: 1, vertexColors: true, alphaTest: 0.5, side: THREE.BackSide }));

  // 뽀글이: 목 띠, 밑단, 다리 구멍
  const fuzz = [];
  const collar = collarBand(body, form);
  add(collar.geometry, boaMaterial(look));
  fuzz.push(...collar.fuzz);
  const edge = [];
  for (let j = 0; j < 160; j++) {
    const a = (j / 160) * TAU - Math.PI;
    const s = form.hem(a);
    edge.push(body.point(s - 0.002, a, form.radius(s, a) + 0.0045 * Math.sin(a * 17) - 0.012));
  }
  for (const [line, thick] of [[edge, 0.0115], ...form.holes.map((h) => [holeLine(body, form, h), 0.0085])]) {
    const t = trim(line, thick);
    add(t.geometry, boaMaterial(look));
    fuzz.push(...t.fuzz);
  }
  const curls = new SplatMesh({ constructSplats: (splats) => plantCurls(splats, fuzz, look.boaPixels) });

  return {
    cloth: group, curls, ready: curls.initialized,
    dispose() { trash.forEach((x) => x.dispose()); curls.dispose(); },
  };
}

/** 펼친 천 그림에 로고를 원래 비율로 붙여요. */
function drawCloth(look, form) {
  const canvas = document.createElement("canvas");
  const { width: w, height: h } = look.cloth;
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext("2d");
  pen.drawImage(look.cloth, 0, 0);
  const [x, y, wide, ratio] = look.logoAt;
  const perX = around((a) => form.radius(0.15, a)) / (w * WRAP); // 그림 1픽셀의 실제 크기
  const perY = (form.collar - form.hem(0)) / h;
  const lw = wide * w * LOGO, lh = (lw * ratio * perX) / perY;
  pen.drawImage(look.logo, x * w - lw / 2, y * h - lh / 2, lw, lh);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function boaMaterial(look) {
  return new THREE.MeshStandardMaterial({ map: look.boa, color: 0xcfc4b4, roughness: 1, side: THREE.DoubleSide });
}

function closeSeam(geometry) {
  const n = geometry.attributes.normal;
  for (let i = 0; i <= ROWS; i++) {
    const a = i * (COLS + 1), b = a + COLS;
    const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
}

/** 목을 감싸는 넓은 뽀글이 띠 */
function collarBand(body, form) {
  const rows = 12, pos = [], uv = [], index = [], fuzz = [];
  const base = (a) => form.radius(form.collar, a);
  const at = (w, a, out) => {
    const s = form.collar - 0.01 + form.collarWide * w;
    const puff = 0.011 * Math.sin(Math.PI * clamp(w, 0, 1)) ** 0.5 + 0.004;
    return body.point(s, a, base(a) * (1 - 0.03 * w) + puff, out);
  };
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= COLS; j++) {
    const a = (j / COLS) * TAU - Math.PI;
    const p = at(i / rows, a);
    pos.push(p.x, p.y, p.z);
    uv.push((j / COLS) * 4, i / rows);
    if (i < rows && j < COLS) {
      const k = i * (COLS + 1) + j;
      index.push(k, k + COLS + 1, k + 1, k + 1, k + COLS + 1, k + COLS + 2);
    }
  }
  const random = dice(3);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < 20000; i++) {
    const w = random() * 1.04 - 0.02, a = random() * TAU - Math.PI;
    at(w, a, p);
    body.point(form.collar - 0.01 + form.collarWide * w, a, 0, q);
    const out = p.clone().sub(q).normalize();
    fuzz.push({ p: p.clone(), out, u: (a / TAU) * 4 + 9, v: w });
  }
  return { geometry: surface(pos, uv, index), fuzz };
}

/** 가장자리를 따라가는 가는 뽀글이 테두리 */
function trim(line, thick) {
  const curve = new THREE.CatmullRomCurve3(line, true, "centripetal");
  const geometry = new THREE.TubeGeometry(curve, 220, thick * 0.8, 8, true);
  const p = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv;
  const long = curve.getLength();
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * long * 4, uv.getY(i) * 0.3);
  const random = dice(5), fuzz = [];
  const count = Math.round(long * 6500);
  for (let i = 0; i < count; i++) {
    const k = Math.floor(random() * p.count);
    const out = new THREE.Vector3().fromBufferAttribute(n, k);
    const at = new THREE.Vector3().fromBufferAttribute(p, k).addScaledVector(out, thick * 0.2);
    at.x += (random() - 0.5) * 0.004; at.y += (random() - 0.5) * 0.004; at.z += (random() - 0.5) * 0.004;
    fuzz.push({ p: at, out, u: random() * 4, v: random() });
  }
  return { geometry, fuzz };
}

function surface(pos, uv, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** 다리 구멍의 둘레를 따라가는 선 */
function holeLine(body, form, h) {
  const inHole = (s, a) => {
    const p = body.point(s, a, form.radius(s, a));
    return Math.hypot(p.x - h.x, p.y - h.y, Math.max(0, p.z - h.top)) - h.r;
  };
  // 구멍의 한가운데 찾기
  let best = [1, 0, 0];
  const side = h.y > body.midY ? 1 : -1;
  let count = 0, sumS = 0, sumA = 0;
  for (let s = -0.15; s < 0.3; s += 0.01) for (let a = 0.9; a < Math.PI; a += 0.04) {
    const d = inHole(s, a * side);
    if (d < best[0]) best = [d, s, a * side];
    if (d < 0) { count++; sumS += s; sumA += a * side; }
  }
  const s0 = count ? sumS / count : best[1], a0 = count ? sumA / count : best[2];
  const line = [];
  for (let i = 0; i < 64; i++) {
    const t = (i / 64) * TAU;
    let low = 0, high = 0.26;
    for (let k = 0; k < 22; k++) {
      const m = (low + high) / 2;
      if (inHole(s0 + m * Math.cos(t), a0 + (m * Math.sin(t)) / 0.17) < 0) low = m; else high = m;
    }
    const s = s0 + low * Math.cos(t), a = a0 + (low * Math.sin(t)) / 0.17;
    line.push(body.point(s, a, form.radius(s, a) - 0.003));
  }
  return line;
}

/** 상품 사진의 뽀글이 색을 그대로 가져와서 작은 털 뭉치를 심어요. */
function plantCurls(splats, fuzz, pixels) {
  const random = dice(11);
  const size = new THREE.Vector3(), turn = new THREE.Quaternion(), color = new THREE.Color();
  for (const { p, out, u, v } of fuzz) {
    const x = Math.floor((((u % 1) + 1) % 1) * (pixels.width - 1));
    const y = Math.floor(clamp(v, 0, 1) * (pixels.height - 1));
    const k = (y * pixels.width + x) * 4;
    const light = (pixels.data[k] + pixels.data[k + 1] + pixels.data[k + 2]) / 765;
    const lift = clamp((light - 0.45) / 0.4, 0, 1); // 밝은 곳이 튀어나온 뭉치예요.
    p.addScaledVector(out, 0.001 + 0.0048 * lift * (0.6 + 0.6 * random()));
    const shade = 0.86 + 0.18 * lift;
    color.setRGB(pixels.data[k] / 255 * shade, pixels.data[k + 1] / 255 * shade, pixels.data[k + 2] / 255 * shade);
    size.setScalar(0.0013 + 0.0013 * random());
    turn.set(random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    splats.pushSplat(p, size, turn, 0.95, color);
  }
}

/** 늘 같은 순서로 나오는 무작위 수. 사이즈를 바꿔도 털 모양이 튀지 않아요. */
function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 강아지 점 3D의 원래 상태를 기억해 두고, 옷에 닿는 털만 눌러요. */
export function createFur(dog, body, toDog) {
  const splats = dog.packedSplats;
  const list = [];
  const p = new THREE.Vector3();
  splats.forEachSplat((i, center, scales, quat, opacity, color) => {
    p.copy(center).applyMatrix4(toDog);
    if (p.x > body.start && p.z > body.midZ + body.bend * 0.85) return; // 머리
    const [s, a, r] = body.locate(p.x, p.y, p.z);
    if (s < body.s0 - 0.05 || s > body.neck + 0.1 || r > 0.34) return;
    list.push({
      i, s, a, r, p: p.clone(), center: center.clone(), scales: scales.clone(), quat: quat.clone(), opacity, color: color.clone(),
    });
  });
  const toWeb = toDog.clone().invert();
  let touched = new Set();
  const c = new THREE.Color(), out = new THREE.Vector3();

  return function press(form) {
    const now = new Set();
    for (const f of list) {
      let r = f.r, dark = 1, show = 1;
      if (form) {
        const hem = form.hem(f.a), end = form.collar + form.collarWide - 0.02;
        const on = smooth(hem - 0.03, hem + 0.012, f.s) * (1 - smooth(end - 0.015, end + 0.02, f.s));
        const limit = form.radius(f.s, f.a) - CLOTH;
        const leg = form.hole(f.p);
        const free = smooth(-0.004, 0.022, leg); // 다리 구멍 안의 털은 그대로
        const over = f.r - limit;
        // 몸에서 멀리 뜬 털 가닥은 옷 밖에 혼자 남으니 숨겨요.
        if (over >= 0.075 && f.p.z < body.midZ && f.p.z > body.midZ - 0.24 && leg < 0.12) show = 1 - on * smooth(0, 0.012, leg);
        if (over > 0 && over < 0.075) r = mix(f.r, limit - 0.006 * (1 - Math.exp(-over / 0.02)), on * free);
        // 옷이 드리우는 옅은 그늘
        const nearHem = f.s < hem ? Math.exp((f.s - hem) / 0.014) : 0;
        const nearHole = leg < 0 && f.p.z > form.holes[0].top - 0.05 ? Math.exp(leg / 0.012) : 0;
        if (over > -0.03) dark = 1 - 0.2 * Math.max(nearHem, nearHole);
      }
      if (Math.abs(r - f.r) < 1e-5 && dark > 0.995 && show > 0.995) continue;
      now.add(f);
      body.point(f.s, f.a, r, out).applyMatrix4(toWeb);
      splats.setSplat(f.i, out, f.scales, f.quat, f.opacity * show, c.copy(f.color).multiplyScalar(dark));
    }
    for (const f of touched) if (!now.has(f)) splats.setSplat(f.i, f.center, f.scales, f.quat, f.opacity, f.color);
    touched = now;
    splats.needsUpdate = true;
    dog.updateVersion();
    return now.size;
  };
}

/** garment.py가 만든 garment.json과 천 그림을 불러와요. */
export async function loadGarment(url) {
  const base = new URL(url, location.href);
  const res = await fetch(base);
  if (!res.ok) throw new Error(`옷 파일을 받지 못했어요 (${res.status})`);
  const garment = await res.json();
  const picture = async (name) => {
    const image = new Image();
    image.crossOrigin = "anonymous"; // S3처럼 주소가 다른 곳에 둬도 색을 읽을 수 있게 해요.
    image.src = new URL(name, base).href;
    await image.decode();
    return image;
  };
  const [cloth, logo, boa] = await Promise.all([garment.cloth, garment.logo, garment.boa].map(picture));
  const canvas = document.createElement("canvas");
  canvas.width = boa.width;
  canvas.height = boa.height;
  const pen = canvas.getContext("2d");
  pen.drawImage(boa, 0, 0);
  const repeat = (x, y) => {
    const t = new THREE.Texture(boa);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(x, y);
    t.needsUpdate = true;
    return t;
  };
  return {
    ...garment,
    look: { cloth, logo, logoAt: garment.logoAt, boa: repeat(1, 1), boaWide: repeat(4, 6), boaPixels: pen.getImageData(0, 0, canvas.width, canvas.height) },
  };
}

/** 화면에 보여 줄 치수 차이. 맞는지 아닌지는 여기서 정하지 않아요. */
export function compareSize(dog, size) {
  const line = (label, body, garment, more, less) => {
    if (body == null) return `${label}: 강아지 치수를 넣어 주세요`;
    if (garment == null) return `${label}: 사이즈표에 없음`;
    const gap = Math.round((garment - body) * 10) / 10;
    return gap === 0 ? `${label}: 같음` : `${label}: ${Math.abs(gap)}cm ${gap > 0 ? more : less}`;
  };
  return [
    line("목", dog.neck, size.neck, "여유", "부족"),
    line("가슴", dog.chest, size.chest, "여유", "부족"),
    line("등", dog.back, size.back, "김", "짧음"),
  ];
}

/** 심은 털 중에서 옷 밑에 들어간 부분을 숨겨요. 밑단 밖으로 나온 털끝은 그대로 보여요. */
export function createCoatCover(coat, body, toDog) {
  const splats = coat.packedSplats;
  const n = splats.numSplats;
  const steps = body.coatSteps; // 점이 이 개수만큼 모여 털 한 가닥이에요. 첫 점이 뿌리예요.
  const place = new Float32Array(n * 3); // 점마다 [s, a, r]. 옷이 닿을 수 없는 점은 r = -1
  const alpha = new Uint8Array(n);
  const p = new THREE.Vector3();
  splats.forEachSplat((i, center, scales, quat, opacity) => {
    p.copy(center).applyMatrix4(toDog);
    const at = body.locate(p.x, p.y, p.z);
    const head = p.x > body.start && p.z > body.midZ + body.bend * 0.85;
    if (head || at[0] < body.s0 - 0.05 || at[0] > body.neck + 0.1 || at[2] > 0.34) at[2] = -1;
    place.set(at, i * 3);
    alpha[i] = Math.round(opacity * 255);
  });
  const shown = alpha.slice();

  return function cover(form) {
    let rooted = false; // 지금 보는 털의 뿌리가 옷 속에 있나
    const low = new Map(); // 자리마다 배 높이
    const belly = (s) => {
      const key = Math.round(s * 100);
      if (!low.has(key)) low.set(key, body.point(key / 100, Math.PI, body.skin(key / 100, Math.PI)).z);
      return low.get(key);
    };
    const words = splats.packedArray; // 점 하나에 숫자 4개. 첫 번째 숫자의 맨 앞 8비트가 진하기예요.
    for (let i = 0; i < n; i++) {
      let show = 1;
      const s = place[i * 3], a = place[i * 3 + 1], r = place[i * 3 + 2];
      if (i % steps === 0) rooted = false;
      if (form && r >= 0) {
        const hem = form.hem(a), end = form.collar + form.collarWide - 0.012;
        if (s > hem - 0.012 && s < end + 0.02) {
          const on = smooth(hem - 0.012, hem + 0.004, s) * (1 - smooth(end - 0.004, end + 0.02, s));
          const leg = form.hole(body.point(s, a, r, p));
          const free = smooth(-0.006, 0.006, leg); // 다리 구멍 안의 털은 보여요.
          const cloth = form.radius(s, a);
          // 작은 옷은 몸보다 안쪽에 있어서, 몸통 살에서 난 털까지 옷 속으로 봐요. 다리털은 훨씬 바깥이라 남아요.
          if (i % steps === 0) rooted = on > 0.5 && free > 0.5 && r < Math.max(cloth, body.skin(s, a)) + 0.035;
          // 앞다리털은 옷에 눌려 구멍 크기로 모였다가 아래로 갈수록 퍼져요. 그보다 바깥에 뜬 털은 숨겨요.
          const spread = leg < 0.16 ? smooth(0, 0.03, leg - 0.9 * Math.max(0, belly(s) - p.z)) : 0;
          show = 1 - on * free * (rooted ? 1 : Math.max(spread, 1 - smooth(0.012, 0.03, r - cloth)));
        }
      }
      const value = Math.round(alpha[i] * show);
      if (value === shown[i]) continue;
      shown[i] = value;
      words[i * 4] = ((words[i * 4] & 0xffffff) | (value << 24)) >>> 0;
    }
    splats.needsUpdate = true;
    coat.updateVersion();
  };
}
