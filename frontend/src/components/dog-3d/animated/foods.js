// 강아지 앞에 떨어지는 음식의 모양. 상품마다 따로 만들지 않고 종류 여섯 가지에 원료의 색을 입힌다.
// 길이는 보통 강아지 기준(m)이고 강아지 크기에 곱한다. 작아서 안 보이지 않게 실제보다 BIG배 크다. 언제 떨어지고 먹히는지는 meal.js가 정한다.
import * as THREE from "three";
import { makeShade } from "./toys.js";

const TAU = Math.PI * 2, BIG = 1.4;
/** 원료의 색. 모르면 plain */
const TONES = {
  chicken: "#c99a62", duck: "#94583c", beef: "#74452f", salmon: "#dc8c66", fish: "#d8c096", yellow: "#dfb055", green: "#8ba35c", plain: "#b08a5c",
};
const mixed = (tone, other, k) => new THREE.Color(TONES[tone] ?? TONES.plain).lerp(new THREE.Color(other), k);
/** 늘 같은 자리에서 같은 값이 나오는 흩어진 수(0~1) */
const chance = (i) => { const x = Math.sin(i * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };

/** 겉면의 점을 옮긴다 */
function bent(shape, move) {
  const at = shape.attributes.position, p = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) { move(p.fromBufferAttribute(at, i), i); at.setXYZ(i, p.x, p.y, p.z); }
  shape.computeVertexNormals();
  return shape;
}

/** 점마다 밝기를 다르게 한다. light(p) = 1이면 그대로 */
function shaded(shape, light) {
  const at = shape.attributes.position, p = new THREE.Vector3(), color = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) color.fill(light(p.fromBufferAttribute(at, i)), i * 3, i * 3 + 3);
  shape.setAttribute("color", new THREE.BufferAttribute(color, 3));
  return shape;
}

/** 얇게 말린 고기: 가장자리가 울퉁불퉁하고 휘었다. 결이 있고 가장자리가 짙다 */
function strip(seed) {
  const L = 0.030, W = 0.0105, edge = (x) => 0.86 + 0.16 * Math.sin(x * 210 + seed * 3) + 0.08 * Math.sin(x * 520 + seed) - 0.45 * Math.max(0, Math.abs(x) / L - 0.72) ** 1.2;
  const flat = shaded(new THREE.BoxGeometry(L * 2, 0.0026, W * 2, 40, 1, 10), (p) => {
    const rim = Math.max(Math.abs(p.z) / W, Math.abs(p.x) / L);
    return 1.12 - 0.5 * rim ** 6 + 0.13 * Math.sin(p.z * 1500 + Math.sin(p.x * 160 + seed) * 2.2) * (1 - rim * 0.5);
  });
  return bent(flat, (p) => {
    const t = p.x / L;
    p.z *= edge(p.x);
    p.y += 0.0058 * (Math.cos(t * 2.7 + seed * 1.4) + 1) * 0.6 + p.z * 0.32 * Math.sin(t * 2.4 + seed * 2) + 0.0007 * Math.sin(p.x * 420 + p.z * 300) + 0.0018;
  });
}
/** 위아래가 살짝 눌린 사료 한 알 */
const pellet = () => bent(new THREE.SphereGeometry(0.0088, 14, 10), (p) => {
  const far = Math.hypot(p.x, p.z) / 0.0088;
  p.y *= 0.66 - 0.16 * Math.exp(-far * far * 9);
});
/** 겉에 골이 비틀려 있는 껌 */
const twist = () => bent(new THREE.CylinderGeometry(0.0064, 0.0064, 0.056, 30, 24).rotateZ(Math.PI / 2), (p) => {
  const end = 1 - Math.max(0, Math.abs(p.x) / 0.028 - 0.86) * 2.6, a = Math.atan2(p.z, p.y), r = Math.hypot(p.y, p.z) * end * (1 + 0.17 * Math.cos(5 * a + p.x * 90));
  p.y = Math.cos(a) * r; p.z = Math.sin(a) * r;
});
/** 뼈다귀 모양 비스킷 */
function bone() {
  const s = new THREE.Shape(), R = 0.0078, L = 0.016, W = 0.0058;
  s.moveTo(-L, W);
  s.lineTo(L, W);
  s.absarc(L + 0.002, W, R, Math.PI * 0.86, -Math.PI * 0.38, true);
  s.absarc(L + 0.002, -W, R, Math.PI * 0.38, -Math.PI * 0.86, true);
  s.lineTo(-L, -W);
  s.absarc(-L - 0.002, -W, R, -Math.PI * 0.14, -Math.PI * 1.38, true);
  s.absarc(-L - 0.002, W, R, Math.PI * 1.38, Math.PI * 0.14, true);
  return new THREE.ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0018, bevelSize: 0.0016, bevelSegments: 3, curveSegments: 10 }).rotateX(-Math.PI / 2).translate(0, 0.0018, 0);
}
/** 바삭하게 말린 덩어리: 모서리가 닳고 겉이 우둘투둘하다 */
function chunk(seed) {
  const rough = (p) => Math.sin(p.x * 620 + seed * 2) * Math.sin(p.y * 560 + seed) * Math.sin(p.z * 590 + seed * 5), size = 0.92 + 0.22 * chance(seed);
  const cube = bent(new THREE.BoxGeometry(0.0155, 0.0125, 0.0145, 7, 7, 7), (p) => {
    p.multiplyScalar(size * (1 - 0.30 * Math.max(0, p.length() / 0.0078 - 1)) * (1 + 0.075 * rough(p)));
    p.x += p.y * 0.18 * (chance(seed + 2) - 0.5); p.z += p.x * 0.22 * (chance(seed + 5) - 0.5);
  });
  return shaded(cube, (p) => 1.02 + 0.14 * rough(p)).translate(0, 0.006 * size, 0);
}

const dry = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.82, ...more }), streaked = { vertexColors: true };

/** 흩어 놓을 자리: [옆, 높이, 앞, 돌린 각도] */
const heap = (rings) => rings.flatMap(([n, far, y], k) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * TAU + k * 0.5 + chance(i + k * 9) * 0.35, r = n > 1 ? far * (0.9 + 0.22 * chance(i * 3 + k)) : 0;
  return [Math.sin(a) * r, y, Math.cos(a) * r, chance(i + k * 5) * TAU];
}));

const KINDS = {
  /** 육포 */
  jerky: (tone) => {
    const look = dry(mixed(tone, "#5b3323", 0.34), { ...streaked, roughness: 0.46 });
    return [[-0.006, 0, -0.010, 0.3], [0.008, 0.001, 0.010, -0.42], [0.001, 0.0062, 0.001, 1.15]].map((at, i) => ({ mesh: new THREE.Mesh(strip(i), look), at }));
  },
  /** 사료 알갱이 */
  kibble: (tone) => {
    const shape = pellet(), looks = [0.55, 0.66, 0.46].map((k) => dry(mixed(tone, "#6a4a30", k)));
    return heap([[1, 0, 0.0058], [6, 0.0195, 0.0058], [5, 0.035, 0.0058], [3, 0.0105, 0.0155]]).map((at, i) => ({ mesh: new THREE.Mesh(shape, looks[i % 3]), at }));
  },
  /** 껌과 스틱 */
  stick: (tone) => {
    const shape = twist(), look = dry(mixed(tone, "#ffe9c4", 0.16), { roughness: 0.5 });
    return [[-0.002, 0.0066, -0.012, 0.18], [0.003, 0.0066, 0.011, -0.24], [0, 0.0185, 0, 0.9]].map((at) => ({ mesh: new THREE.Mesh(shape, look), at }));
  },
  /** 비스킷 */
  biscuit: (tone) => {
    const shape = shaded(bone(), (p) => (p.y > 0.0068 ? 1.06 : 0.80) + 0.05 * Math.sin(p.x * 700) * Math.sin(p.z * 640)), look = dry(mixed(tone, "#d9a764", 0.5), streaked);
    return [[-0.013, 0, -0.012, 0.3], [0.013, 0, 0.012, -0.55], [0.001, 0.0082, 0.001, 1.2]].map((at) => ({ mesh: new THREE.Mesh(shape, look), at }));
  },
  /** 동결건조와 트릿 */
  cube: (tone) => {
    const look = dry(mixed(tone, "#f0dcbc", 0.30), { ...streaked, roughness: 0.95 });
    return heap([[1, 0, 0], [5, 0.021, 0], [2, 0.0095, 0.0125]]).map((at, i) => ({ mesh: new THREE.Mesh(chunk(i), look), at }));
  },
  /** 죽, 캔, 화식처럼 그릇에 담긴 것 */
  bowl: (tone) => {
    const side = [[0, 0.0012], [0.030, 0.0012], [0.034, 0], [0.037, 0.0012], [0.049, 0.0150], [0.0505, 0.0166], [0.0485, 0.0168], [0.036, 0.0042], [0, 0.0034]].map(([x, y]) => new THREE.Vector2(x, y));
    const dish = new THREE.Group(), soup = new THREE.Group(), look = dry(mixed(tone, "#fff1d8", 0.30), { roughness: 0.42 });
    dish.add(new THREE.Mesh(new THREE.LatheGeometry(side, 48), new THREE.MeshPhysicalMaterial({ color: "#f7efe2", roughness: 0.32, clearcoat: 0.6, side: THREE.DoubleSide })), soup);
    soup.add(new THREE.Mesh(bent(new THREE.SphereGeometry(0.0445, 36, 12, 0, TAU, 0, Math.PI / 2), (p) => { p.y = p.y * 0.12 + 0.0012 * Math.sin(p.x * 260) * Math.cos(p.z * 230); }), look));
    const bits = [mixed(tone, "#7a4424", 0.25), new THREE.Color("#e98a35"), new THREE.Color("#86a84e")].map((color) => dry(color, { ...streaked, roughness: 0.6 })), bit = chunk(3).scale(0.55, 0.5, 0.55);
    for (const [i, [x, , z, turn]] of heap([[1, 0, 0], [5, 0.017, 0], [8, 0.032, 0]]).entries()) {
      const one = new THREE.Mesh(bit, bits[i % 3 === 1 ? 1 : i % 4 === 2 ? 2 : 0]);
      one.position.set(x, 0.0052 - 0.09 * Math.hypot(x, z), z);
      one.rotation.set(0.3 * chance(i), turn, 0.3 * chance(i + 7));
      soup.add(one);
    }
    soup.position.y = 0.0118;
    return [{ mesh: dish, at: [0, 0, 0, 0], soup }];
  },
};
export const FOOD_KINDS = Object.keys(KINDS);

/**
 * 음식 하나. pieces = 따로 떨어지고 먹히는 조각 { mesh, at: 놓이는 자리 [옆, 높이, 앞, 돌린 각도], soup: 그릇에 담긴 것 }
 * @param {{ kind: string, tone: string }} look 종류와 원료(features/pet-agent/play/foodLook.ts)
 */
export function makeFood({ kind, tone }, unit) {
  const pieces = (KINDS[kind] ?? KINDS.cube)(tone), group = new THREE.Group(), shade = makeShade();
  for (const { mesh } of pieces) group.add(mesh);
  group.add(shade);
  group.scale.setScalar(unit * BIG);
  shade.position.y = 0.0011;
  return {
    group, pieces, shade, size: unit * BIG, isBowl: kind === "bowl", wide: kind === "bowl" ? 0.155 : 0.12,
    top: (kind === "bowl" ? 0.0225 : 0.0165) * BIG, // 먹을 때 입의 높이
    dispose() { group.removeFromParent(); group.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); },
  };
}
