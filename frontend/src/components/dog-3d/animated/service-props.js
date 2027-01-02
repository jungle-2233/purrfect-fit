// 서비스 장면의 소품: 나무, 산책줄, 청진기, 병원 팻말, 방석, 여행 가방. 만드는 함수마다 { group, dispose, follow? }를 준다.
// follow가 있으면 강아지의 뼈를 따라 움직이고, 없으면 받침 위에 놓인다. 길이는 보통 강아지 기준(m)이다.
import * as THREE from "three";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const paint = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.82, envMapIntensity: 0.7, ...more });
const mesh = (geometry, material, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); return m; };

/** 소품 밑의 흐린 그림자 */
function shadow(wide, deep = wide) {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, "rgba(40,44,38,.42)"); fade.addColorStop(0.55, "rgba(40,44,38,.22)"); fade.addColorStop(1, "rgba(40,44,38,0)");
  g.fillStyle = fade; g.fillRect(0, 0, 64, 64);
  const m = mesh(new THREE.PlaneGeometry(wide, deep), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false }), 0, 0.0008, 0);
  m.rotation.x = -Math.PI / 2;
  return m;
}

function bundle(parts, more = {}) {
  const group = new THREE.Group();
  group.add(...parts);
  return { group, dispose: () => group.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }), ...more };
}

export function makeTree() {
  const leaf = paint("#7fa663"), light = paint("#98bb78");
  const crown = [[0, 0.205, 0, 0.068, leaf], [0.04, 0.17, 0.02, 0.05, leaf], [-0.042, 0.172, 0.012, 0.052, light], [0.006, 0.168, 0.042, 0.048, light], [0, 0.25, 0.006, 0.046, light]];
  return bundle([shadow(0.17), mesh(new THREE.CylinderGeometry(0.010, 0.014, 0.15, 14), paint("#9a7350"), 0, 0.075, 0), ...crown.map(([x, y, z, r, m]) => mesh(new THREE.SphereGeometry(r, 28, 20), m, x, y, z))]);
}

const head = new THREE.Matrix4();
/** 뼈의 "처음 자세 → 지금 자세" 행렬 */
function boneMatrix({ motion }, name) {
  const o = motion.names.indexOf(name) * 12, n = motion.now;
  return head.set(n[o], n[o + 1], n[o + 2], n[o + 3], n[o + 4], n[o + 5], n[o + 6], n[o + 7], n[o + 8], n[o + 9], n[o + 10], n[o + 11], 0, 0, 0, 1);
}

export function makeLeash({ motion }) {
  const u = motion.scale, line = paint("#3f7d5c", { roughness: 0.6 }), group = new THREE.Group();
  const rope = mesh(new THREE.BufferGeometry(), line), grip = mesh(new THREE.TorusGeometry(0.022 * u, 0.0048 * u, 12, 40), line);
  grip.scale.y = 1.35;
  group.add(rope, grip);
  const back = motion.rest.chest.clone().add(V(0, 0.075 * u, 0)), from = V(), to = V();
  return {
    group,
    dispose() { rope.geometry.dispose(); grip.geometry.dispose(); line.dispose(); },
    follow(dog, k, t) {
      from.copy(back).applyMatrix4(boneMatrix(dog, "chest"));
      const sway = Math.sin(t * 4.1) * 0.006 * u;
      to.set(from.x + (0.05 * u + sway) * k, from.y + (0.17 * u + sway) * k, from.z + 0.06 * u * k);
      const mid = from.clone().lerp(to, 0.5); mid.y -= 0.03 * u * k; mid.z -= 0.02 * u * k;
      rope.geometry.dispose();
      rope.geometry = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from.clone(), mid, to.clone()), 40, 0.0042 * u, 10);
      grip.position.copy(to).add(V(0.004 * u, 0.028 * u, 0.006 * u)); grip.rotation.set(0, 0.9, -0.3); grip.scale.set(k, 1.35 * k, k);
    },
  };
}

const NECK_BONES = /^(chest|neck|scap|upper)/;
/** 목과 가슴의 살 가운데 from에서 dir 쪽으로 가장 멀리 나온 거리. 늘어진 귀와 얼굴과 허리는 세지 않는다 */
function reachOf({ skin: { pos, bone }, motion }) {
  const isNeck = motion.names.map((name) => NECK_BONES.test(name)), p = V(), near = [];
  for (let i = 0; i < pos.length / 3; i++) if (isNeck[bone[i * 4]] && pos[i * 3 + 2] > motion.rest.chest.z) near.push(i);
  return (from, dir) => {
    let far = 0;
    for (const i of near) {
      p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).sub(from);
      const along = p.dot(dir);
      if (along > far && along > 0.97 * p.length()) far = along;
    }
    return far;
  };
}

/** 목에 건 청진기. 목뒤를 돌아 가슴 앞에서 한 줄로 모이고, 끝에 둥근 판이 달린다. 강아지마다 목과 가슴의 굵기를 재서 털 위에 얹는다 */
export function makeStethoscope(dog) {
  const { motion } = dog, { rest, scale: u } = motion, far = reachOf(dog), lift = 0.024 * u;
  const from = rest.chest.clone().lerp(rest.neck1, 0.9), front = V(0, -0.42, 0.9).normalize(), nape = V(0, 0.9, -0.3).normalize();
  const at = (x, y, z, more = 0) => { const dir = V(x, y, z).normalize(); return dir.clone().multiplyScalar(far(from, dir) + lift + more).add(from); };
  const around = (deg) => { const a = (deg * Math.PI) / 180; const c = Math.cos(a), to = c > 0 ? front : nape; return at(Math.sin(a), to.y * Math.abs(c), to.z * Math.abs(c)); };
  const join = at(0.05, -0.56, 0.8, 0.012 * u), end = at(0.2, -0.92, 0.66, 0.014 * u);
  const tube = paint("#2f5d8c", { roughness: 0.42 }), steel = paint("#c3ccd4", { roughness: 0.28, metalness: 0.55, envMapIntensity: 1.3 }), white = paint("#f7fafb", { roughness: 0.4 });
  const pipe = (points, r) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, "centripetal"), 120, r * u, 14), tube);
  const loop = pipe([join, ...[32, 62, 95, 130, 180, 230, 265, 298, 328].map(around), join], 0.0062), drop = pipe([join, join.clone().lerp(end, 0.5).add(V(0, 0, 0.006 * u)), end], 0.0068);
  const knot = mesh(new THREE.SphereGeometry(0.0105 * u, 24, 16), steel, ...join.toArray());
  const disc = new THREE.Group(), out = V(0.3, -0.12, 1).normalize();
  const plate = (r, h, y, material) => { const m = mesh(new THREE.CylinderGeometry(r * u, r * u, h * u, 48), material, 0, y * u, 0); return m; };
  disc.add(plate(0.033, 0.014, 0, steel), plate(0.026, 0.003, 0.0078, white));
  disc.position.copy(end).addScaledVector(out, 0.004 * u).add(V(0, -0.026 * u, 0)); disc.quaternion.setFromUnitVectors(V(0, 1, 0), out);
  const all = new THREE.Group(), group = new THREE.Group();
  all.add(loop, drop, knot, disc); group.add(all); group.matrixAutoUpdate = false;
  return {
    group, dispose: () => group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }),
    follow(one, k) { all.scale.setScalar(k); all.position.copy(from).multiplyScalar(1 - k); group.matrix.copy(boneMatrix(one, "chest")); group.matrixWorldNeedsUpdate = true; },
  };
}

const slab = (w, h, r) => { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y); return s; };
const block = (w, h, d, r, material) => { const b = 0.004, g = new THREE.ExtrudeGeometry(slab(w - 2 * b, h - 2 * b, r), { depth: d - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 4, curveSegments: 12 }); g.translate(0, 0, -d / 2 + b); return new THREE.Mesh(g, material); };
const FACE = (50 * Math.PI) / 180; // 처음 보는 쪽을 마주 본다(dog-stage.js의 START)

/** 십자가가 그려진 병원 팻말 */
export function makeSign() {
  const white = paint("#ffffff"), green = paint("#3c9a78"), board = new THREE.Group();
  const plate = block(0.15, 0.15, 0.016, 0.03, green), up = block(0.032, 0.096, 0.012, 0.006, white), side = block(0.096, 0.032, 0.012, 0.006, white);
  up.position.z = side.position.z = 0.008;
  board.add(plate, up, side); board.position.y = 0.285; board.rotation.y = FACE;
  return bundle([shadow(0.15), mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.22, 16), paint("#c9d3cf"), 0, 0.11, 0), mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.012, 40), paint("#c9d3cf"), 0, 0.006, 0), board]);
}

/** 둘레가 도톰한 방석. 강아지 길이에 맞춰 앞뒤로 길다 */
export function makeBed({ motion, feetZ }) {
  const soft = paint("#b9826a", { roughness: 1 }), cream = paint("#f6eadb", { roughness: 1 }), u = motion.scale, wide = 0.165, long = 0.262, r = 0.032;
  const rim = mesh(new THREE.TorusGeometry(1, 0.17, 24, 96), soft); rim.geometry.rotateX(Math.PI / 2);
  const at = rim.geometry.attributes.position;
  for (let i = 0; i < at.count; i++) { // 도넛을 타원으로 늘려도 둘레의 굵기는 그대로 둔다
    const x = at.getX(i), z = at.getZ(i), a = Math.atan2(z, x), off = (Math.hypot(x, z) - 1) / 0.17;
    at.setXYZ(i, Math.cos(a) * (wide + off * r), r * 0.85 + (at.getY(i) / 0.17) * r * 0.85, Math.sin(a) * (long + off * r));
  }
  rim.geometry.computeVertexNormals();
  const pad = mesh(new THREE.SphereGeometry(1, 48, 24), cream, 0, 0.012, 0); pad.scale.set(wide, 0.03, long);
  const prop = bundle([shadow(0.48, 0.62), rim, pad]);
  prop.follow = (_, k) => { prop.group.position.set(0, 0, feetZ + 0.045 * u); prop.group.scale.setScalar(k * u); };
  return prop;
}

export function makeSuitcase() {
  const shell = paint("#5f8fb4", { roughness: 0.55 }), dark = paint("#35566f", { roughness: 0.5 }), cream = paint("#fff6e6"), all = new THREE.Group();
  const body = block(0.15, 0.185, 0.07, 0.024, shell); body.position.y = 0.108;
  const ribs = [-0.05, 0.05].map((x) => { const one = block(0.007, 0.165, 0.077, 0.003, dark); one.position.set(x, 0.108, 0); return one; });
  const handle = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-0.03, 0.2, 0), V(-0.03, 0.262, 0), V(-0.022, 0.27, 0), V(0.022, 0.27, 0), V(0.03, 0.262, 0), V(0.03, 0.2, 0)], false, "catmullrom", 0.2), 60, 0.0045, 10), dark);
  const wheels = [-0.05, 0.05].map((x) => { const w = mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.05, 20), dark, x, 0.011, 0); w.rotation.x = Math.PI / 2; return w; });
  const paw = [[0, 0.098, 0.019], [-0.022, 0.121, 0.009], [-0.008, 0.131, 0.0095], [0.008, 0.131, 0.0095], [0.022, 0.121, 0.009]].map(([x, y, r]) => { const one = mesh(new THREE.SphereGeometry(r, 20, 14), cream, x, y, 0.035); one.scale.z = 0.22; return one; });
  all.add(body, ...ribs, handle, ...wheels, ...paw); all.rotation.y = FACE - 0.25;
  return bundle([shadow(0.22), all]);
}
