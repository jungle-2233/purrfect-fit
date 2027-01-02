// 바닥에 놓인 장난감: 공과 터그 줄. 모양과 물리만 맡고, 누가 잡고 있는지는 games.js가 정한다.
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** 바닥에 눌린 둥근 그림자 */
function blob() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), f = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  f.addColorStop(0, 'rgba(60,45,35,.5)'); f.addColorStop(0.5, 'rgba(60,45,35,.24)'); f.addColorStop(1, 'rgba(60,45,35,0)'); g.fillStyle = f; g.fillRect(0, 0, 64, 64);
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false });
}
const disc = (material) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material); m.renderOrder = -1; return m; };
/** 물건 밑의 그림자. 크기는 scale로 정한다 */
export const makeShade = () => disc(blob());

// 우리 사이트에서 파는 "행복한댕냥이 방울 딸랑이 공 장난감 3개입"의 파란 공: 축구공처럼 오각형 12개와 육각형 20개로 구멍이 뚫리고, 속에 방울이 들었다
function latticeShape() {
  const g = (1 + Math.sqrt(5)) / 2, corners = [[0, 1, g], [0, 1, -g], [0, -1, g], [0, -1, -g]].flatMap(([x, y, z]) => [V(x, y, z), V(y, z, x), V(z, x, y)]).map(v => v.normalize()), near = (a, b) => a !== b && a.distanceTo(b) < 1.1, third = (a, b) => a.clone().multiplyScalar(2).add(b).divideScalar(3), faces = [];
  const round = (list) => { const c = list.reduce((s, v) => s.add(v), V()).divideScalar(list.length), n = c.clone().normalize(), x = list[0].clone().sub(c).normalize(), y = n.clone().cross(x), turn = (v) => { const d = v.clone().sub(c); return Math.atan2(d.dot(y), d.dot(x)); }; return { c, list: list.sort((p, q) => turn(p) - turn(q)) }; };
  for (const a of corners) faces.push(round(corners.filter(b => near(a, b)).map(b => third(a, b))));
  corners.forEach((a, i) => corners.forEach((b, j) => corners.forEach((c, k) => { if (i < j && j < k && near(a, b) && near(b, c) && near(a, c)) faces.push(round([third(a, b), third(b, a), third(b, c), third(c, b), third(c, a), third(a, c)])); })));
  const EDGE = 6, SIDE = [[0, 1], [0.42, 1], [0.72, 0.988], [0.92, 0.955], [1, 0.90], [0.92, 0.845], [0.72, 0.81], [0.42, 0.80], [0, 0.80]], pos = [], ix = []; // SIDE = 살의 단면: [이웃 면과의 경계(0)에서 구멍 가장자리(1)까지, 가운데에서의 거리]
  for (const { c, list } of faces) {
    const from = pos.length / 3, m = list.length * EDGE, inner = list[0].clone().add(list[1]).multiplyScalar(0.5).distanceTo(c);
    for (let i = 0; i < m; i++) { const e = Math.floor(i / EDGE), rim = list[e].clone().lerp(list[(e + 1) % list.length], (i % EDGE) / EDGE), out = rim.clone().sub(c), far = out.length(), hole = c.clone().addScaledVector(out, 0.70 * (0.3 * far + 0.7 * inner) / far); for (const [t, r] of SIDE) pos.push(...rim.clone().lerp(hole, t).normalize().multiplyScalar(r).toArray()); }
    for (let i = 0; i < m; i++) for (let j = 0; j < SIDE.length - 1; j++) { const a = from + i * SIDE.length + j, b = from + ((i + 1) % m) * SIDE.length + j; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const shape = new THREE.BufferGeometry(); shape.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); shape.setIndex(ix); shape.computeVertexNormals();
  const n = shape.attributes.normal, p = V(); for (let i = 0; i < n.count; i++) if (i % SIDE.length === 0 || i % SIDE.length === SIDE.length - 1) { p.fromArray(pos, i * 3).normalize(); if (i % SIDE.length) p.negate(); n.setXYZ(i, p.x, p.y, p.z); } // 면끼리 만나는 곳이 꺾여 보이지 않게
  return shape;
}

export function makeBall() {
  const shell = new THREE.Mesh(latticeShape(), new THREE.MeshPhysicalMaterial({ color: '#2b7fe0', roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.4 })), bell = new THREE.Group(), mesh = new THREE.Group(), shade = disc(blob());
  const metal = new THREE.MeshStandardMaterial({ color: '#dfe3e6', metalness: 0.9, roughness: 0.28 }), slit = new THREE.MeshBasicMaterial({ color: '#2b2e31' }); bell.add(new THREE.Mesh(new THREE.SphereGeometry(0.30, 20, 14), metal), new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.024, 6, 24, Math.PI).rotateZ(Math.PI), slit)); mesh.add(shell, bell);
  const ball = {
    mesh, shade, at: mesh.position, v: V(), r: 0.03, held: false, resting: true,
    size(r) { ball.r = r; mesh.scale.setScalar(r); },
    /** 날아가고 튀고 구른다 */
    fly(dt, unit) {
      if (ball.held || ball.resting) return; const { at, v, r } = ball, G = 5.2 * unit;
      for (let k = 0; k < 4; k++) {
        const h = dt / 4; v.y -= G * h; at.addScaledVector(v, h);
        if (at.y < r) { at.y = r; const hit = v.y < -0.3 * unit; if (v.y < 0) v.y *= -0.52; if (v.y < 0.16 * unit) v.y = 0; if (hit) { v.x *= 0.8; v.z *= 0.8; } }
        if (at.y <= r * 1.02) { const slow = Math.exp(-1.9 * h); v.x *= slow; v.z *= slow; }
      }
      const s = Math.hypot(v.x, v.z); if (s > 1e-4) mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(V(v.z / s, 0, -v.x / s), s * dt / r));
      if (s < 0.03 * unit && v.y === 0) { ball.resting = true; v.set(0, 0, 0); }
    },
    /** 지금 빠르기로 던지면 멈출 때까지 바닥에서 나아가는 거리와 방향 */
    reach(unit) {
      const { at, v } = ball, from = at.clone(), speed = v.clone(), turn = mesh.quaternion.clone(); for (let i = 0; i < 600 && !ball.resting; i++) ball.fly(1 / 60, unit);
      const far = at.clone().sub(from).setY(0); at.copy(from); v.copy(speed); mesh.quaternion.copy(turn); ball.resting = false; return far;
    },
    draw() { bell.quaternion.copy(mesh.quaternion).invert(); bell.position.set(0, -0.46, 0).applyQuaternion(bell.quaternion); shade.position.set(ball.at.x, 0.0012, ball.at.z); const h = Math.max(0, ball.at.y - ball.r) / ball.r; shade.scale.setScalar(ball.r * (2.7 + h * 0.25)); shade.material.opacity = 1 / (1 + h * 0.3); },
    dispose() { for (const o of [mesh, shade]) o.traverse(m => { m.geometry?.dispose(); m.material?.map?.dispose(); m.material?.dispose(); }); },
  };
  return ball;
}

// 터그 줄은 "트릭시 로프 볼"(전체 27cm, 줄 굵기 1cm, 공 지름 6.5cm): 주황과 연두를 꼰 면 줄. 한쪽은 손잡이 고리, 가운데는 매듭과 술, 다른 쪽은 줄을 감아 만든 공
const N = 19, KNOT = 7, RING = 16; // 마디 수(0 = 고리 끝, N-1 = 공 가운데), 매듭이 있는 마디, 줄 둘레의 점 수
const ORANGE = new THREE.Color('#ea5d14'), LIME = new THREE.Color('#a6dc16'), GREY = new THREE.Color('#43545c');
const LOOP = [0.45, 0.92, 1, 1, 0.92, 0.72, 0.42, 0.12]; // 고리 끝에서 매듭까지, 고리가 벌어진 정도

/** 두 색을 꼰 줄의 겉면을 더해 가는 그릇 */
function yarn() {
  const pos = [], col = [], ix = [];
  /** rows마디짜리 줄 하나. twist = 한 마디에 꼬이는 정도 */
  const add = (rows, twist, start = 0) => { const from = pos.length / 3; for (let i = 0; i < rows; i++) for (let j = 0; j < RING; j++) { const k = ((j / RING * 4 + i * twist + start) % 4 + 4) % 4, c = Math.floor(k) % 2 ? LIME : ORANGE, d = 0.58 + 0.42 * Math.sin((k % 1) * Math.PI); pos.push(0, 0, 0); col.push(c.r * d, c.g * d, c.b * d); if (i < rows - 1) { const a = from + i * RING + j, b = from + i * RING + (j + 1) % RING; ix.push(a, b, a + RING, b, b + RING, a + RING); } } return from; };
  const build = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix); return g; };
  return { add, build };
}
const at = V(), dir = V(), n = V(), b = V();
/** 겉면의 점을 curve를 따라 놓는다 */
function wind(array, from, rows, twist, r, curve, start = 0) {
  n.set(0, 1, 0); curve.getTangent(0, dir); if (Math.abs(dir.y) > 0.9) n.set(1, 0, 0);
  for (let i = 0; i < rows; i++) { const t = i / (rows - 1); curve.getPoint(t, at); curve.getTangent(t, dir); n.addScaledVector(dir, -n.dot(dir)); if (n.lengthSq() < 1e-6) n.set(1, 0, 0).addScaledVector(dir, -dir.x); n.normalize(); b.crossVectors(dir, n); for (let j = 0; j < RING; j++) { const a = j / RING * 6.2832, lobe = r * (0.82 + 0.22 * Math.abs(Math.sin((j / RING * 4 + i * twist + start) * Math.PI))), c = Math.cos(a) * lobe, s = Math.sin(a) * lobe, o = (from + i * RING + j) * 3; array[o] = at.x + n.x * c + b.x * s; array[o + 1] = at.y + n.y * c + b.y * s; array[o + 2] = at.z + n.z * c + b.z * s; } }
}
const line = (point) => ({ getPoint: (t, out) => out.copy(point(t)), getTangent: (t, out) => out.copy(point(Math.min(1, t + 0.01))).sub(point(Math.max(0, t - 0.01))).normalize() });

/** 줄을 감아 만든 공. 여섯 쪽마다 네 가닥씩, 이웃한 쪽과 엇갈린 방향으로 감긴다. 반지름 1 */
function fistShape() {
  const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), made = yarn(), list = [];
  for (const [n, along, across] of [[X, Y, Z], [Y, Z, X], [Z, X, Y]]) for (const side of [1, -1]) for (const off of [-0.55, -0.185, 0.185, 0.55]) { const start = list.length * 1.7; list.push([made.add(17, 0.30, start), start, line(t => { const a = (t - 0.5) * 1.95, dip = Math.max(0, Math.abs(a) - 0.62) / 0.36; return n.clone().multiplyScalar(side * Math.cos(a)).addScaledVector(along, Math.sin(a)).addScaledVector(across, off).normalize().multiplyScalar(0.835 - 0.20 * dip * dip); })]); }
  const g = made.build(); for (const [from, start, curve] of list) wind(g.attributes.position.array, from, 17, 0.30, 0.175, curve, start); g.computeVertexNormals(); return g;
}
function knotShape() { const made = yarn(), from = made.add(90, 0.16), g = made.build(); wind(g.attributes.position.array, from, 90, 0.16, 0.40, line(t => { const a = t * Math.PI * 2; return V(Math.sin(a) + 1.5 * Math.sin(2 * a), Math.cos(a) - 1.5 * Math.cos(2 * a), -Math.sin(3 * a) * 0.9).multiplyScalar(0.36); })); g.computeVertexNormals(); return g; }

export function makeRope() {
  const ROWS = 190, TWIST = 0.115, made = yarn(); made.add(ROWS, TWIST); const g = made.build();
  const look = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }), group = new THREE.Group(), tube = new THREE.Mesh(g, look), fist = new THREE.Group(), knot = new THREE.Mesh(knotShape(), look), tassel = new THREE.Group(); tube.frustumCulled = false; group.add(tube, fist, knot, tassel);
  fist.add(new THREE.Mesh(fistShape(), look), new THREE.Mesh(new THREE.SphereGeometry(0.80, 20, 14), new THREE.MeshStandardMaterial({ color: '#8a4a12', roughness: 1 })));
  const hair = new THREE.CylinderGeometry(0.05, 0.13, 2.4, 5).translate(0, 1.5, 0), hairLooks = [ORANGE, LIME, GREY].map(color => new THREE.MeshStandardMaterial({ color, roughness: 0.95 })); for (let i = 0; i < 30; i++) { const h = new THREE.Mesh(hair, hairLooks[i % 3]), a = i * 2.4, s = 0.10 + 0.62 * Math.sqrt((i + 0.5) / 30); h.rotation.set(Math.sin(a) * s, 0, Math.cos(a) * s); h.scale.y = 0.75 + 0.45 * ((i * 0.37) % 1); tassel.add(h); }
  const shadeLook = blob(), shades = Array.from({ length: 8 }, () => { const s = disc(shadeLook); group.add(s); return s; });
  const p = Array.from({ length: N }, () => V()), q = Array.from({ length: N }, () => V()), path = Array.from({ length: (KNOT + 1) * 2 + N - KNOT - 1 }, () => V()), curve = new THREE.CatmullRomCurve3(path), wide = Array.from({ length: KNOT + 1 }, () => V(0, 0, 1)), up = V(), way = V();
  const low = (i) => i === N - 1 ? rope.fist : rope.r, weight = (i) => rope.pins.has(i) ? 0 : i === N - 1 ? 0.35 : 1; // 공은 무거워서 덜 끌려간다
  const rope = {
    group, p, long: 0.3, r: 0.009, fist: 0.03, pins: new Map(), /** 공이 파고들지 못하는 자리들: [가운데, 반지름] */ solid: [],
    /** 강아지 크기에 곱한다. 숫자는 상품의 실제 치수(m) */
    size(unit) { rope.long = 0.2375 * unit; rope.r = 0.006 * unit; rope.fist = 0.0325 * unit; },
    /** 그 마디를 잡을 수 있는 거리 */
    reach: (i) => i === N - 1 ? rope.fist * 1.15 : rope.r * 3.6,
    /** 바닥에 구불하게 놓일 모양을 정한다 */
    plan(x, z, yaw) { rope.laid = p.map((_, i) => { const t = i / (N - 1) - 0.5, bend = Math.sin(t * 5.2) * rope.long * 0.10; return V(x + (Math.cos(yaw) * t * rope.long - Math.sin(yaw) * bend) * 0.96, Math.max(rope.r, rope.fist * (1 - (N - 1 - i) / 3.4)), z + (Math.sin(yaw) * t * rope.long + Math.cos(yaw) * bend) * 0.96); }); },
    lay(x, z, yaw) { rope.plan(x, z, yaw); rope.drop(0); },
    /** 놓일 모양 그대로 high만큼 위에서 떨어뜨린다 */
    drop(high) { for (let i = 0; i < N; i++) { p[i].copy(rope.laid[i]); p[i].y += high; q[i].copy(p[i]); } },
    /** 놀고 난 뒤 정해 둔 모양으로 스르르 펴진다 */
    tidy(k) { for (let i = 0; i < N; i++) { p[i].lerp(rope.laid[i], k); q[i].copy(p[i]); } },
    move(dt, unit) {
      const seg = rope.long / (N - 1), steps = 3, h = dt / steps;
      for (let s = 0; s < steps; s++) {
        for (let i = 0; i < N; i++) { if (rope.pins.has(i)) { q[i].copy(p[i]); p[i].copy(rope.pins.get(i)); continue; } const vx = p[i].clone().sub(q[i]).multiplyScalar(0.985); if (p[i].y <= low(i) * 1.05) { vx.x *= 0.72; vx.z *= 0.72; } q[i].copy(p[i]); p[i].add(vx); p[i].y -= 6 * unit * h * h; }
        for (let k = 0; k < 28; k++) {
          for (let i = 0; i < N - 1; i++) { const a = p[i], b = p[i + 1], d = up.copy(b).sub(a), l = d.length() || 1e-6, wa = weight(i), wb = weight(i + 1); if (!wa && !wb) continue; d.multiplyScalar((l - seg) / l / (wa + wb)); a.addScaledVector(d, wa); b.addScaledVector(d, -wb); }
          if (k % 4 === 0) for (let i = 0; i < N - 2; i++) { const a = p[i], b = p[i + 2], d = up.copy(b).sub(a), l = d.length() || 1e-6; if (l > seg * 1.72) continue; d.multiplyScalar((l - seg * 1.72) / l * 0.22); if (!rope.pins.has(i)) a.add(d); if (!rope.pins.has(i + 2)) b.sub(d); } // 굵은 줄이라 심하게 꺾이지 않는다
        }
        if (!rope.pins.has(N - 1)) for (const [at, r] of rope.solid) { const d = up.copy(p[N - 1]).sub(at), l = d.length() || 1e-6, far = r + rope.fist; if (l < far) p[N - 1].addScaledVector(d, (far - l) / l); }
        for (let i = 0; i < N; i++) if (!rope.pins.has(i)) p[i].y = Math.max(p[i].y, low(i));
      }
    },
    draw() {
      // 고리는 줄이 가는 쪽의 옆으로 벌어진다. 바닥에서는 납작하게 눕고, 들려 있을 때는 전에 벌어졌던 쪽을 지킨다
      for (let i = 0; i <= KNOT; i++) { way.copy(p[Math.min(KNOT + 1, i + 1)]).sub(p[Math.max(0, i - 1)]).normalize(); const s = wide[i], flat = up.set(-way.z, 0, way.x); if (flat.dot(s) < 0) flat.negate(); s.addScaledVector(flat, 0.12).addScaledVector(way, -s.dot(way)).normalize(); const w = LOOP[i] * rope.r * 2.3; path[KNOT - i].copy(p[i]).addScaledVector(s, w); path[KNOT + 1 + i].copy(p[i]).addScaledVector(s, -w); }
      for (let i = KNOT + 1; i < N; i++) path[KNOT + 1 + i].copy(p[i]);
      wind(g.attributes.position.array, 0, ROWS, TWIST, rope.r, curve); g.attributes.position.needsUpdate = true; g.computeVertexNormals();
      way.copy(p[N - 1]).sub(p[N - 2]).normalize(); fist.position.copy(p[N - 1]); fist.scale.setScalar(rope.fist); fist.quaternion.setFromUnitVectors(up.set(0, 1, 0), way);
      way.copy(p[KNOT + 1]).sub(p[KNOT - 1]).normalize(); knot.position.copy(p[KNOT]); knot.position.y = Math.max(knot.position.y, rope.r * 1.5); knot.scale.setScalar(rope.r * 2.05); knot.quaternion.setFromUnitVectors(up.set(0, 0, 1), way); tassel.position.copy(knot.position).addScaledVector(wide[KNOT], rope.r * 1.3); tassel.scale.setScalar(rope.r * 1.7); tassel.quaternion.setFromUnitVectors(up.set(0, 1, 0), way.copy(wide[KNOT]).multiplyScalar(0.9).add(V(0, 0.42, 0)).normalize());
      shades.forEach((s, k) => { const last = k === 7, a = p[last ? N - 1 : Math.round(k / 6 * (N - 4))], r = last ? rope.fist * 0.55 : rope.r; s.position.set(a.x, 0.0011, a.z); s.scale.setScalar(r * (5.5 + a.y / r * 0.3)); }); shadeLook.opacity = 0.6;
    },
    dispose() { group.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); },
  };
  return rope;
}
export const ROPE_ENDS = [0, N - 1]; // 손으로 잡는 두 끝: 고리, 공
export const ROPE_BITES = [1, N - 4]; // 강아지가 무는 곳: 고리, 공 바로 앞의 줄(공은 강아지 입보다 크다)

/** 뿅뿅 올라오는 하트 */
export function makeHearts() {
  const s = new THREE.Shape(); s.moveTo(0, -0.9); s.bezierCurveTo(-0.5, -0.45, -1.05, -0.1, -1.05, 0.38); s.bezierCurveTo(-1.05, 0.82, -0.72, 1, -0.5, 1); s.bezierCurveTo(-0.25, 1, -0.08, 0.86, 0, 0.66); s.bezierCurveTo(0.08, 0.86, 0.25, 1, 0.5, 1); s.bezierCurveTo(0.72, 1, 1.05, 0.82, 1.05, 0.38); s.bezierCurveTo(1.05, -0.1, 0.5, -0.45, 0, -0.9);
  const shape = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.24, bevelSize: 0.16, bevelSegments: 6, curveSegments: 20 }).center(), looks = ['#ff5d7a', '#ff8aa0', '#ff4468'].map(color => new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.7, emissive: color, emissiveIntensity: 0.25, transparent: true }));
  const group = new THREE.Group(), live = [];
  return {
    group, get count() { return live.length; },
    /** 그릴 준비를 미리 할 때 쓰는 하트. 재질을 버리지 않아서, 하트가 다 사라져도 셰이더가 남는다 */
    sample: () => new THREE.Mesh(shape, looks[0]),
    /** at에서 하나 띄운다 */
    pop(at, size, i) { const mesh = new THREE.Mesh(shape, looks[i % 3].clone()); mesh.position.copy(at); group.add(mesh); live.push({ mesh, size, t: 0, long: 1.5 + (i * 0.37 % 1) * 0.5, sway: i * 2.1, x: at.x, z: at.z, y: at.y }); },
    move(dt, camera) {
      for (let i = live.length - 1; i >= 0; i--) { const h = live[i], u = (h.t += dt) / h.long; if (u >= 1) { h.mesh.removeFromParent(); h.mesh.material.dispose(); live.splice(i, 1); continue; }
        const pop = u < 0.16 ? 1.25 * Math.sin(u / 0.16 * Math.PI / 2) : 1 + 0.25 * Math.max(0, 1 - (u - 0.16) / 0.12), side = Math.sin(h.t * 3.4 + h.sway) * h.size * 0.55;
        h.mesh.quaternion.copy(camera.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.sin(h.t * 2.6 + h.sway) * 0.5, Math.sin(h.t * 3 + h.sway) * 0.16))); h.mesh.position.set(h.x, h.y + h.size * 9 * (1 - (1 - u) ** 1.7), h.z).add(V(side, 0, 0).applyQuaternion(camera.quaternion)); h.mesh.scale.setScalar(h.size * pop); h.mesh.material.opacity = u > 0.72 ? (1 - u) / 0.28 : 1; }
    },
    dispose() { shape.dispose(); looks.forEach(l => l.dispose()); live.forEach(h => h.mesh.material.dispose()); },
  };
}
