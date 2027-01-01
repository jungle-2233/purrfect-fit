// 푸른 들판: 하늘, 언덕, 바람에 흔들리는 풀과 들꽃, 누른 곳 표시. 강아지를 따라 끝없이 이어진다.
// 콩이 화면에서는 카메라가 늘 한쪽을 보고, 산책 모임에서는 카메라가 강아지 둘레를 돈다(around). around일 때만 언덕과 나무를 빙 둘러 세우고 여러 마리의 발밑을 눕힌다.
import * as THREE from 'three';

const FRONT_PATCH = 11;                       // 풀을 심는 네모 땅의 한 변(m, 기본 강아지 기준). 강아지가 움직이면 뒤쪽 풀이 앞으로 옮겨 간다
const FRONT_BLADES = 52000, FLOWERS = 420;
const AROUND = { patch: 14, blades: 84000, ahead: 0.2, dogs: 4 }; // 카메라가 도는 들판: 땅의 한 변, 풀, 보는 쪽으로 땅을 미는 정도(한 변의 몇 배), 내 강아지 말고 풀을 눕힐 강아지 수
// 구름마다 [옆으로 떨어진 거리, 높이, 폭]
const CLOUDS = [[-15, 7.6, 9], [-3, 9.6, 6.4], [9, 8.2, 8.4], [21, 9.4, 7]];
const CLOUDS_AROUND = [[-15, 6.6, 9], [-1, 8.6, 6.4], [14, 7.2, 8.4], [33, 8.8, 7], [52, 6.9, 9.5], [71, 8.3, 6.8], [92, 7.1, 8.6], [112, 8.9, 7.2], [-34, 7.8, 7.6], [-52, 8.8, 9], [-72, 7, 7.4], [-93, 8.4, 8.8]];
const HILL = '#aed49b';                  // 가까운 언덕의 색
const FAR = '#a9cf86';                   // 먼 풀의 색. 땅과 풀이 이 색으로 흐려진다
/** 평소의 빛깔(sRGB 0~1). low와 high는 하늘의 아래와 위, light는 땅에 곱하는 빛, haze는 먼 곳이 뿌연 정도, snow는 눈이 덮인 정도, sun은 햇살, shade는 지나가는 구름 그림자, cloud는 구름의 진하기. 날씨(../walk/weather.js)가 tint()로 바꾼다 */
export const USUAL = { low: [0.905, 0.96, 0.965], high: [0.56, 0.795, 0.945], light: [1, 1, 1], haze: 0, snow: 0, sun: 0, shade: 0, cloud: 0.92 };
const random = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

const NOISE = /* glsl */`
float h21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), f.x), f.y); }
vec3 grassTone(vec2 p) { float n = noise(p * .55) * .6 + noise(p * 1.9) * .4; return mix(vec3(.335, .565, .225), vec3(.520, .725, .315), n); }`;
/** 날씨에 맞춰 땅의 색을 바꾼다. d = 카메라에서 떨어진 거리, top = 눈이 쌓이는 정도(풀의 끝일수록 1) */
const WEATHER = /* glsl */`uniform vec3 uLight, uLow; uniform float uHaze, uSnow; vec3 weathered(vec3 c, float d, float top) { c = mix(c, vec3(.925, .945, .975) * (.90 + .10 * dot(c, vec3(1.))), uSnow * top) * uLight; return mix(c, uLow, uHaze * smoothstep(3., 32., d)); }`;

/** 풀의 자리(seed)를 가까운 것끼리 이웃하게 늘어놓는다. 그래픽 카드는 이웃한 풀 몇 올을 한꺼번에 셈해서, 모두 화면 밖이어야 셈이 준다(SKIP) */
function gather(seeds) {
  const CELLS = 24, old = seeds.slice(), cell = i => { const x = Math.floor(old[i * 4] * CELLS), y = Math.floor(old[i * 4 + 1] * CELLS); return y * CELLS + (y % 2 ? CELLS - 1 - x : x); };
  const order = Uint32Array.from({ length: seeds.length / 4 }, (_, i) => i), cells = order.map(cell); order.sort((p, q) => cells[p] - cells[q]);
  order.forEach((from, to) => seeds.set(old.subarray(from * 4, from * 4 + 4), to * 4));
}

/** 멀리 줄지어 선 나무. 동그란 잎 뭉치를 겹쳐 그리고 왼쪽 위에 햇빛을 준다 */
function drawTrees(next) {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 2048; c.height = 164; const ball = (x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  for (let i = 0; i < 15; i++) {
    const x = (i + 0.2 + next() * 0.6) / 15 * 1940 + 54, r = 26 + next() * 20, base = 150, y = base - r * 1.55, puffs = Array.from({ length: 11 }, (_, k) => { const a = k / 11 * Math.PI * 2; return [x + Math.cos(a) * r * (0.52 + next() * 0.2), y + Math.sin(a) * r * (0.42 + next() * 0.2), r * (0.40 + next() * 0.16)]; });
    g.fillStyle = '#8d9a6c'; g.fillRect(x - r * 0.07, y, r * 0.14, base - y); for (const [px, py, pr] of puffs) ball(px, py + pr * 0.16, pr, '#77aa67'); ball(x, y, r * 0.7, '#77aa67'); for (const [px, py, pr] of puffs) ball(px - pr * 0.10, py - pr * 0.10, pr * 0.86, '#8abb75'); for (const [px, py, pr] of puffs) if (py < y + r * 0.1) ball(px - pr * 0.22, py - pr * 0.26, pr * 0.55, '#a0cb88');
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 2; t.anisotropy = 4; return t;
}

export function createField(scene, { around = false } = {}) {
  const PATCH = around ? AROUND.patch : FRONT_PATCH, BLADES = around ? AROUND.blades : FRONT_BLADES;
  const group = new THREE.Group(), next = random(5), U = { uTime: { value: 0 }, uGrown: { value: 1 }, uLow: { value: new THREE.Vector3(...USUAL.low) }, uHigh: { value: new THREE.Vector3(...USUAL.high) }, uLight: { value: new THREE.Vector3(1, 1, 1) }, uHaze: { value: 0 }, uSnow: { value: 0 }, uShade: { value: 0 }, uAt: { value: new THREE.Vector2() }, uUnit: { value: 1 }, uFar: { value: new THREE.Color(FAR).convertLinearToSRGB() }, uEye: { value: new THREE.Vector3() }, uDog: { value: new THREE.Vector4() }, uToys: { value: Array.from({ length: 4 }, () => new THREE.Vector2(99, 99)) }, ...(around ? { uAhead: { value: new THREE.Vector2() }, uPack: { value: Array.from({ length: AROUND.dogs }, () => new THREE.Vector3(99, 99, 1)) } } : {}) };
  group.visible = false; scene.add(group);
  const mat = (vertexShader, fragmentShader, more = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, vertexShader, fragmentShader, ...more });

  // 하늘: 화면 전체에 칠한다
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat('out vec2 v; void main() { v = position.xy; gl_Position = vec4(position.xy, .99999, 1.); }', 'in vec2 v; out vec4 o; uniform vec3 uLow, uHigh; void main() { float k = smoothstep(.15, 1., v.y); o = vec4(mix(uLow, uHigh, k), 1.); }', { depthWrite: false })); sky.frustumCulled = false; sky.renderOrder = -10; group.add(sky);

  // 구름과 언덕: 멀리 있어서 강아지를 거의 따라온다
  const away = new THREE.Group(); group.add(away);
  /** 앞쪽에 펼친 그림의 점을, 카메라가 도는 들판에서는 둥글게 감아 세운다. z = 카메라에서 떨어진 거리(-) */
  const wrap = (x, z) => around ? [-z * Math.sin(x / -z), z * Math.cos(x / -z)] : [x, z];
  const puff = (() => { const c = document.createElement('canvas'); c.width = 512; c.height = 200; const g = c.getContext('2d'), r = random(3); g.filter = 'blur(7px)'; for (let i = 0; i < 26; i++) { const x = 90 + r() * 332, tall = 1 - Math.abs(x - 256) / 210, s = 24 + 46 * tall * r(); g.fillStyle = `rgba(255,255,255,${0.55 + 0.4 * r()})`; g.beginPath(); g.arc(x, 140 - tall * 58 * r(), s, 0, 7); g.fill(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const puffs = new THREE.Group(); away.add(puffs);
  const cloud = new THREE.MeshBasicMaterial({ map: puff, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.92 }), clouds = (around ? CLOUDS_AROUND : CLOUDS).map(([x, y, w]) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.39), cloud); const [cx, cz] = wrap(x, -39); m.position.set(cx, y, cz); if (around) m.rotation.y = -x / 39; m.renderOrder = -9; m.userData.x = x; puffs.add(m); return m; });
  const hill = (z, base, wave, color, order) => { // 물결 모양 띠
    const n = 160, wide = around ? Math.PI * 2 * -z : 120, whole = f => around ? Math.round(f * -z) / -z : f, v = [], ix = []; for (let i = 0; i <= n; i++) { const x = (i / n - 0.5) * wide, y = base + wave.reduce((s, [a, f, p]) => s + a * Math.sin(x * whole(f) + p), 0), [px, pz] = around ? wrap(x, z) : [x, 0]; v.push(px, y, pz, px, -3, pz); if (i < n) { const q = i * 2; ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, toneMapped: false, side: THREE.DoubleSide })); if (!around) m.position.z = z; m.renderOrder = order; away.add(m); return m;
  };
  const hills = [hill(-37, 2.5, [[0.9, 0.11, 1], [0.5, 0.23, 2]], '#c3dfc4', -8), hill(-33, 1.35, [[0.7, 0.14, 4], [0.3, 0.33, 0]], HILL, -7)].map(({ material: { color } }) => ({ color, base: color.clone().convertLinearToSRGB().toArray() }));
  const grove = drawTrees(random(9)), row = new THREE.PlaneGeometry(around ? Math.PI * 2 * 32.5 : 130, 5.2, around ? 96 : 1); if (around) { grove.repeat.x = 3; const p = row.attributes.position; for (let i = 0; i < p.count; i++) { const [x, z] = wrap(p.getX(i), -32.5); p.setXYZ(i, x, p.getY(i), z + 32.5); } }
  const trees = new THREE.Mesh(row, new THREE.MeshBasicMaterial({ map: grove, transparent: true, depthWrite: false, toneMapped: false })); trees.position.set(0, 2.9, -32.5); trees.renderOrder = -6; away.add(trees);

  // 땅. 카메라가 돌면 강아지 그림자의 땅과 깊이가 엎치락뒤치락해서 깊이를 적지 않는다. 높이서 보면 먼 땅이 넓게 보이므로, 얼룩을 넣고 멀수록 언덕의 색으로 이어지게 한다
  const FAR_LAND = around ? `mix(uFar * (.93 + .13 * noise(p.xz / uUnit * .32)), vec3(${new THREE.Color(HILL).convertLinearToSRGB().toArray().map((v) => v.toFixed(3))}), smoothstep(12., 34., d))` : 'uFar';
  // 지나가는 구름의 그림자. 카메라가 도는 들판에서만 쓴다
  const SHADE = at => around ? `if (uShade > 0.) c *= 1. - uShade * (1. - smoothstep(4., 11., d)) * smoothstep(.45, .7, noise(${at} * .16 + uTime * vec2(.05, .02)));` : '';
  const land = new THREE.Mesh(new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2), mat(`out vec3 p; uniform vec2 uAt; uniform float uUnit; void main() { p = position * uUnit; p.xz += uAt; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`, `${NOISE} ${WEATHER} in vec3 p; out vec4 o; uniform vec3 uFar, uEye; uniform float uUnit, uTime, uShade; void main() { vec3 c = grassTone(p.xz / uUnit) * .86; float d = distance(p.xz, uEye.xz) / uUnit; c = mix(c, ${FAR_LAND}, smoothstep(3., 15., d)); ${SHADE('p.xz / uUnit')} o = vec4(weathered(c, d, 1.), 1.); }`, around ? { depthWrite: false } : {})); land.frustumCulled = false; land.renderOrder = -5; group.add(land);

  // 풀: 한 올이 세모 두 개. 땅의 네모 안에서 자리를 돌려 쓴다
  const blade = new THREE.InstancedBufferGeometry(); blade.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -0.62, 0.55, 0, 0.62, 0.55, 0, 0, 1, 0], 3)); blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const seeds = new Float32Array(BLADES * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = next(); if (around) gather(seeds); blade.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4)); blade.instanceCount = BLADES;
  const MORE = around ? `uniform vec2 uAhead; uniform vec3 uPack[${AROUND.dogs}];` : ''; // 다른 강아지들의 자리와 크기
  const PACK = around ? `for (int i = 0; i < ${AROUND.dogs}; i++) { vec2 b = (q - uPack[i].xy) / uPack[i].z; float n = exp(-dot(b, b) / .030); if (n > near) { near = n; away = b; } }` : '';
  const PLACE = `vec2 q = (seed.xy - .5) * ${PATCH.toFixed(1)}, c = uAt / uUnit + ${around ? 'uAhead' : `vec2(0., -${(PATCH * 0.16).toFixed(2)})`}; q = q + floor((c - q) / ${PATCH.toFixed(1)} + .5) * ${PATCH.toFixed(1)}; vec2 e = abs(q - c) / ${(PATCH / 2).toFixed(1)}; float edge = 1. - smoothstep(.55, 1., max(e.x, e.y));`;
  const BEND = `vec2 away = q - uDog.xy; float near = exp(-dot(away, away) / .030) * uDog.w; ${PACK} float low = 0.; for (int i = 0; i < 4; i++) { vec2 b = q - uToys[i]; low = max(low, exp(-dot(b, b) / .010)); } float gust = sin(uTime * 1.7 + q.x * 1.3 + q.y * .7) * .5 + sin(uTime * 2.9 + q.x * 3.1 - q.y * 1.7) * .22;`;
  // 카메라가 돌면 풀의 대부분이 화면 밖이다. 자리만 보고 화면에 안 들어오는 풀은 나머지를 셈하지 않는다
  const SKIP = around ? 'vec4 at = projectionMatrix * viewMatrix * vec4(vec3(q.x, .05, q.y) * uUnit, 1.); vec2 room = at.ww + .3 * uUnit * (1. + vec2(projectionMatrix[0][0], projectionMatrix[1][1])); if (edge <= 0. || abs(at.x) > room.x || abs(at.y) > room.y) { gl_Position = vec4(2., 2., 2., 1.); return; }' : '';
  const grass = new THREE.Mesh(blade, mat(`${NOISE} ${MORE} in vec4 seed; uniform float uTime, uUnit, uGrown, uShade; uniform vec2 uAt; uniform vec3 uEye; uniform vec4 uDog; uniform vec2 uToys[4]; out vec3 tone; out float up, d, flat_; void main() { ${PLACE} ${SKIP} ${BEND}
    float tall = (.040 + .052 * seed.w * seed.w + .018 * noise(q * 2.3)) * edge * (1. - .62 * near) * (1. - .88 * low) * uGrown, a = seed.z * 6.283, wide = .0052 * (.7 + .6 * seed.w); up = position.y; vec3 p = vec3(q.x, 0., q.y); vec2 side = vec2(cos(a), sin(a)); d = distance(q, uEye.xz / uUnit); wide *= 1. + d * .16;
    p.xz += side * position.x * wide; p.y = up * tall; p.xz += (vec2(cos(a * 3.), sin(a * 3.)) * .32 + vec2(gust * .34, gust * .12) + normalize(away + 1e-4) * near * .9) * tall * up * up; vec2 under = away + vec2(.05, .04); tone = mix(grassTone(q) * .86, grassTone(q) * (.80 + .36 * seed.w), edge) * (1. - .45 * exp(-dot(under, under) / .055)) * (1. - .30 * low); ${SHADE('q').replace('c *=', 'tone *=')} flat_ = edge; gl_Position = projectionMatrix * viewMatrix * vec4(p * uUnit, 1.); }`, `${WEATHER} in vec3 tone; in float up, d, flat_; out vec4 o; uniform vec3 uFar; void main() { vec3 c = tone * mix(1., mix(.74, 1.22, up), flat_); o = vec4(weathered(mix(c, uFar, smoothstep(3., 15., d)), d, mix(1., .35 + .65 * up, flat_)), 1.); }`, { side: THREE.DoubleSide })); grass.frustumCulled = false; group.add(grass);

  // 들꽃: 꽃잎 다섯 장을 셰이더로 그린다
  const flower = new THREE.InstancedBufferGeometry(); flower.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); flower.setIndex([0, 1, 2, 1, 3, 2]); const fs = new Float32Array(FLOWERS * 4); for (let i = 0; i < FLOWERS; i++) { const near = i % 4 && i > 0 ? i - i % 4 : i; if (near === i) fs.set([next(), next(), next(), next()], i * 4); else fs.set([(fs[near * 4] + (next() - 0.5) * 0.05 + 1) % 1, (fs[near * 4 + 1] + (next() - 0.5) * 0.05 + 1) % 1, fs[near * 4 + 2], next()], i * 4); } flower.setAttribute('seed', new THREE.InstancedBufferAttribute(fs, 4)); flower.instanceCount = FLOWERS;
  const petals = new THREE.Mesh(flower, mat(`${NOISE} ${MORE} in vec4 seed; uniform float uTime, uUnit, uGrown; uniform vec2 uAt; uniform vec4 uDog; uniform vec2 uToys[4]; out vec2 v; out vec3 tone; void main() { ${PLACE} ${BEND} v = position.xy; float tall = (.075 + .035 * seed.w) * edge * (1. - .7 * near) * (1. - .8 * low) * uGrown, s = .0135 * (.75 + .5 * seed.w) * edge * uGrown; vec3 p = vec3(q.x + gust * .03, tall, q.y); p.x += position.x * s; p.y += position.y * s * .72; p.z -= position.y * s * .6; tone = seed.z < .5 ? vec3(1., .99, .95) : seed.z < .8 ? vec3(1., .86, .36) : vec3(.98, .72, .80); gl_Position = projectionMatrix * viewMatrix * vec4(p * uUnit, 1.); }`, `${WEATHER} in vec2 v; in vec3 tone; out vec4 o; void main() { float r = length(v), a = atan(v.y, v.x), edge = .62 + .36 * abs(cos(a * 2.5)); if (r > edge) discard; o = vec4(weathered(r < .27 ? vec3(.96, .72, .22) : tone * (.90 + .1 * r), 0., .55), 1.); }`, { side: THREE.DoubleSide })); petals.frustumCulled = false; group.add(petals);

  // 누른 곳: 퍼지는 고리
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, depthTest: false, toneMapped: false })); ring.visible = false; ring.renderOrder = 5; group.add(ring); let ringAt = 9;

  return {
    group,
    mark(x, z) { ring.position.set(x, 0.02, z); ringAt = 0; },
    /** 강아지 자리(m)와 크기에 맞춰 들판을 옮긴다. toys = 풀을 눕힐 장난감의 자리 넷. pack = 카메라가 도는 들판에서 { yaw 카메라가 있는 쪽, dogs 다른 강아지들 [{ x, z, size }] } */
    update(dt, camera, at, unit, toys = [], pack = null) {
      if (pack) {
        U.uAhead.value.set(Math.sin(pack.yaw), Math.cos(pack.yaw)).multiplyScalar(-PATCH * AROUND.ahead);
        U.uPack.value.forEach((p, i) => { const dog = pack.dogs[i]; if (dog) p.set(dog.x / unit, dog.z / unit, dog.size / unit); else p.set(99, 99, 1); });
      }
      toys.forEach((toy, i) => U.uToys.value[i].set(toy.x / unit, toy.z / unit));
      U.uTime.value += dt; U.uAt.value.set(at.x, at.z); U.uUnit.value = unit; U.uEye.value.copy(camera.position); U.uDog.value.set(at.x / unit, at.z / unit, 0, 1);
      away.position.set(camera.position.x * (around ? 1 : 0.94), 0, camera.position.z); away.scale.setScalar(1); if (around) puffs.rotation.y = U.uTime.value * -0.0015; else for (const c of clouds) c.position.x = c.userData.x + Math.sin(U.uTime.value * 0.02 + c.userData.x) * 2;
      ringAt += dt; const k = ringAt / 0.6; ring.visible = k < 1; ring.scale.setScalar(unit * (0.03 + 0.10 * Math.sqrt(Math.min(1, k)))); ring.material.opacity = 0.9 * (1 - k);
    },
    /** 돌아갈 때 풀과 꽃이 땅으로 내려가는 정도(1 = 다 자란 풀) */
    grow(k) { U.uGrown.value = k; },
    /** 하늘과 땅의 빛깔을 바꾼다. look = USUAL과 같은 값들 */
    tint({ low, high, light, haze, snow, shade, cloud: dense }) {
      U.uLow.value.set(...low); U.uHigh.value.set(...high); U.uLight.value.set(...light); U.uHaze.value = haze; U.uSnow.value = snow; U.uShade.value = shade;
      const white = [0.925, 0.945, 0.975]; for (const { color, base } of hills) color.setRGB(...base.map((v, i) => { const c = (v + (white[i] - v) * snow * 0.8) * light[i]; return Math.min(1, c + (low[i] - c) * haze); }), THREE.SRGBColorSpace);
      trees.material.color.setRGB(...light.map((v, i) => v ** 2.2 * (1 + snow * [0.75, 0.5, 1.1][i]))); trees.material.opacity = 1 - haze * 0.75; cloud.opacity = dense; cloud.color.setScalar(Math.min(1, (light[1] * 1.04) ** 2.2));
    },
    dispose() { group.removeFromParent(); group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); puff.dispose(); grove.dispose(); },
  };
}
