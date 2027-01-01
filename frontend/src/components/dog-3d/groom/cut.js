// 털을 한 올씩, 원래 털의 눕고 굽은 모양을 그대로 줄이거나 키워 컷이 정한 모양의 겉면에서 끝나게 한다. 눈, 코, 주둥이 둘레는 원래 털을 남긴다. 털 자료(dog.bin의 root, col, pts, nor)와 같은 형식으로 돌려주므로 옷과 그림자는 따로 고치지 않아도 바뀐 털을 따른다.
// 42만 올을 눌렀을 때 바로 바꿔야 해서, 컷과 상관없는 값은 강아지가 올 때 한 번만 재 두고(sit) 자를 때(trim)는 배열을 새로 만들지 않는다.
import { earsOf, LONGER, offAxis } from "./body.js";
import { readCut } from "./cuts.js";
import { makeEven } from "./even.js";
import { makeHead } from "./head.js";
import { clamp, ease, follow, mix, rank } from "./shapes.js";

const STRETCH = 1.35; // 털 모양을 그대로 키우는 한계. 더 길어야 하면 겉면 쪽으로 세워 올린다
const WAVY = 2; // 세워 올린 털의 구불거림을 키우는 한계. 그대로 두면 곧은 바늘처럼 보인다
const FLAT = 1.9; // 누운 털이 옆으로 뻗는 길이는 높이의 이 배까지
const BULGE = 0.006; // 머리의 털이 옆으로 뻗다가 둥근 겉면 밖으로 나가도 되는 길이(m)
const ASIDE = 0.013; // 세워 올린 털은 옆으로 이만큼(m)까지, 긴 털은 높이의 반까지 뻗는다
const LONGEST = 0.92; // 털 한 올은 이 배까지만 늘인다(dog.bin이 담을 수 있는 길이에 대해). 넘으면 머리가 네모나게 잘린다
const SOME = 8000; // 부위 사이를 이을 때 골라 보는 털의 수
const PARTS = 5;
const CELL = 0.012; // 둘레의 털을 모아 보통 높이와 방향을 재는 칸(m)
const made = new Float64Array(64 * 3); // 자른 털 한 올의 점들

/** 머리 반지름 */
const sizeOf = ({ half }) => Math.cbrt(half[0] * half[1] * half[2]);
/** 털마다 늘 같은 0~1의 수 */
const dice = (i) => ((i * 7919) % 997) / 997;
const dice2 = (i) => ((i * 6131) % 991) / 991;

/** 이 강아지 얼굴 털의 보통 길이. 처음 받은 털 가운데 몇 올만 본다 */
export function readCoat({ root, bone }, reach, parts) {
  const face = [];
  for (let i = 0; i < Math.min(root.length / 4, 70000); i += 7) {
    const long = (root[i * 4 + 3] / 65535) * reach;
    if (long > 0.001 && parts[bone[i * 4]] === 2) face.push(long);
  }
  return { face: rank(face, 0.6) };
}

/** 점 p에서 선분 ab까지의 거리 */
function apart(x, y, z, a, b) {
  const u = b[0] - a[0], v = b[1] - a[1], w = b[2] - a[2], t = clamp(((x - a[0]) * u + (y - a[1]) * v + (z - a[2]) * w) / (u * u + v * v + w * w || 1e-9), 0, 1);
  return Math.sqrt((x - a[0] - u * t) ** 2 + (y - a[1] - v * t) ** 2 + (z - a[2] - w * t) ** 2);
}

/**
 * 강아지를 미용대에 앉힌다. 컷이 바뀌어도 그대로인 값을 털마다 재 둔다.
 * @param dog { meta: { K, lo, size, bones }, reach, scale, body: readBody, coat: readCoat }
 * @param hair 자르지 않은 털 { root, col, pts, nor, bone, wgt }. 바꾸지 않는다
 * @param first 이 털들이 전체에서 몇 번째부터인지
 */
export function sit(dog, hair, first = 0) {
  const { meta: { K, lo, size, bones }, body, reach } = dog, { root, nor, bone, wgt, pts } = hair, n = root.length / 4, { eyes, nose } = body, wide = Math.abs(eyes[0][0] - eyes[1][0]);
  const at = new Float32Array(n * 3), out = new Float32Array(n * 3), parts = new Float32Array(n * PARTS), high = new Float32Array(n), deep = new Float32Array(n), face = new Float32Array(n), away = new Float32Array(n), neck = new Float32Array(n), heads = new Map(), necks = bones.map((b) => (b.name === "neck2" ? 1 : b.name === "neck1" ? 0.55 : 0));
  const cells = new Map(), cellOf = (q, part) => (((Math.floor(at[q] / CELL) + 64) * 128 + Math.floor(at[q + 1] / CELL) + 64) * 128 + Math.floor(at[q + 2] / CELL) + 64) * PARTS + part;
  const mainPart = (i) => { let main = 0; for (let k = 1; k < PARTS; k++) if (parts[i * PARTS + k] > parts[i * PARTS + main]) main = k; return main; };
  /** 눈, 코, 주둥이에서 얼마나 떨어졌는지(눈 사이의 거리에 견준 값). 가까우면 원래 얼굴을 그대로 둔다. 이마는 조금 위부터 부풀고, 턱은 코에서 조금 멀어도 얼굴이다 */
  function fromFace(x, y, z) {
    const top = (eyes[0][1] + eyes[1][1]) / 2, v = y > top ? mix(top, y, 2.2) : y < nose[1] ? mix(nose[1], y, 0.75) : y;
    return Math.min(apart(x, v, z, nose, eyes[0]), apart(x, v, z, nose, eyes[1]), apart(x, v, z, eyes[0], eyes[1])) / wide;
  }
  /** 둘레 털의 방향을 평균 낸 겉면의 방향을 out에 적고, 이 털이 둘레보다 얼마나 높은지를 high에 적는다. 이 차이가 원래 털의 결이다 */
  function compare(i) {
    const q = i * 3, cell = cellOf(q, mainPart(i)); let x = 0, y = 0, z = 0, sum = 0, count = 0;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
      const near = cells.get(cell + ((a * 128 + b) * 128 + c) * PARTS);
      if (near) { x += near[0]; y += near[1]; z += near[2]; sum += near[3]; count += near[4]; }
    }
    const l = Math.sqrt(x * x + y * y + z * z) || 1e-9;
    out[q] = x / l; out[q + 1] = y / l; out[q + 2] = z / l;
    high[i] = clamp(high[i] / (sum / count || 1e-9), 0.3, 1.5);
  }
  let even = null;
  return {
    n,
    /** from번째부터 to번째 앞까지 잰다. 끝까지 잰 다음 finish로 둘레와 견준다 */
    measure(from, to) {
      for (let i = from; i < to; i++) {
        const o = i * 4, q = i * 3, p = body.at([(root[o] / 65535) * size[0] + lo[0], (root[o + 1] / 65535) * size[1] + lo[1], (root[o + 2] / 65535) * size[2] + lo[2]]), l = Math.sqrt(nor[o] ** 2 + nor[o + 1] ** 2 + nor[o + 2] ** 2) || 1e-9, long = (root[o + 3] / 65535) * reach;
        for (let k = 0; k < 3; k++) at[q + k] = p[k];
        const a = wgt[o] / 255, b = wgt[o + 1] / 255, c = Math.max(0, 1 - a - b), x = nor[o] / l, y = nor[o + 1] / l, z = nor[o + 2] / l;
        parts[i * PARTS + body.parts[bone[o]]] += a; parts[i * PARTS + body.parts[bone[o + 1]]] += b; parts[i * PARTS + body.parts[bone[o + 2]]] += c;
        neck[i] = necks[bone[o]] * a + necks[bone[o + 1]] * b + necks[bone[o + 2]] * c;
        for (let k = 1, s = i * K + 1; k < K; k++, s++) { const v = pts[s]; high[i] = Math.max(high[i], (((v & 511) / 255 - 1) * x + (((v >>> 9) & 511) / 255 - 1) * y + (((v >>> 18) & 511) / 255 - 1) * z) * long); }
        deep[i] = high[i];
        const skull = parts[i * PARTS + 2], far = skull + parts[i * PARTS + 3] > 0 ? fromFace(...p) : 0;
        face[i] = skull * ease(1.1, 0.4, far); away[i] = ease(1.1, 1.9, far);
        const cell = cellOf(q, mainPart(i)), near = cells.get(cell);
        if (near) { near[0] += x; near[1] += y; near[2] += z; near[3] += high[i]; near[4]++; } else cells.set(cell, [x, y, z, high[i], 1]);
      }
    },
    finish(from, to) { for (let i = from; i < to; i++) compare(i); },
    dog, hair, first, at, out, parts, high, deep, face, away, neck,
    /** 부위 사이를 이을 때 쓰는 칸 */
    get even() { even ??= makeEven(at); return even; },
    /** 얼굴 모양마다 머리의 겉면. 한 번 만든 것은 다시 쓴다 */
    headOf(face) {
      const key = JSON.stringify(face);
      if (!heads.has(key)) heads.set(key, makeHead(body, sizeOf(body.head), face));
      return heads.get(key);
    },
  };
}

/**
 * 앉은 강아지의 털을 자른다
 * @param look 컷(cuts.js의 CUTS 가운데 하나와 같은 모양)
 * @returns result는 자른 털 { root, col, pts, nor }와 털마다 남은 몫 left, wanting은 모양을 채우지 못한 털의 수. work(from, to)를 부른 만큼 채워진다
 */
export function trim(seat, look) {
  const { dog, hair, first, n } = seat, { meta: { K }, reach, scale, body, coat } = dog, { root, col, pts, nor } = hair, cut = { ...readCut(look), ears: earsOf(body, coat, look) }, mm = 0.001 / scale;
  const result = { root: root.slice(), col: col.slice(), pts: pts.slice(), nor: nor.slice(), left: new Float32Array(n) };
  const { head, eyes, nose, legs, torso, tail } = body, big = sizeOf(head), shape = cut.face.own ? null : seat.headOf(cut.face), hidden = !!cut.ears.hidden;
  const ears = body.ears.map((ear) => {
    if (!ear || hidden || cut.ears.own) return null;
    const { mm: long, long: more = 0, tassel, round, size = 1 } = cut.ears, half = ear.half.map((v, k) => (k ? v : tassel ? v * 0.5 : v) + long * mm + (k ? 0 : more * mm * 0.5)), ball = Math.max(ear.half[0] * 1.02 + 4 * mm, ((round ?? 0) * big) / size);
    const shift = more * mm * 0.5 + (tassel ? ear.half[0] * 0.5 : 0);
    return { axes: ear.axes.flat(), half: round ? [ball, ball, ball * 0.82] : half, at: ear.at.map((v, k) => v + ear.axes[0][k] * shift), most: round ? ball * 1.2 : (long * 1.8 + more) * mm };
  });
  const pom = cut.tail.pom && tail ? { far: Math.min(cut.tail.pom * mm, tail.total * 0.75), at: tail.spot(0.9) } : null;
  const path = new Float64Array(K * 3), field = new Float64Array(4), axis = new Float64Array(4), skin = new Float64Array(3);
  let tx = 0, ty = 0, tz = 0, fx = 0, fy = 0, fz = 0, foot = 0, kept = 0, size = 1; // 부위마다 바라는 털끝의 자리(뿌리에서의 벡터)와 겉면의 방향을 뼈의 비율로 섞은 값, 몸에서 먼 다리인지, 원래 털을 그대로 두는 정도와 그 길이의 몫
  const add = (share, gx, gy, gz, h, nx, ny, nz) => { const s = share * h; tx += s * gx; ty += s * gy; tz += s * gz; fx += share * nx; fy += share * ny; fz += share * nz; };

  /** 자르지 않는 부위. high는 이 털의 원래 높이, share는 남기는 길이의 몫 */
  const addOwn = (part, high, share, nx, ny, nz) => { kept += part; size += part * (share - 1); add(part, nx, ny, nz, high * share, nx, ny, nz); };

  // 엉덩이 위 방울 두 개의 가운데와 반지름, 둥글게 부풀린 양쪽 엉덩이의 가운데와 반지름
  const hip = cut.body.hips ? { x: (Math.abs(legs[2].top[0]) + Math.abs(legs[3].top[0])) * 0.42, y: mix(torso.low, torso.high, 0.86), z: mix(torso.back, torso.front, 0.13), far: cut.body.hips * mm } : null;
  const bun = cut.body.buns ? { x: Math.abs(legs[2].top[0]) * 0.72, y: mix(torso.low, torso.high, 0.52), z: mix(torso.back, torso.front, 0.1), far: cut.body.buns * mm } : null;
  function addBody(share, i, x, y, z, nx, ny, nz, roll, roll2) {
    const { mm: short, neck: long, skirt = 0, coat: front, chest = 0 } = cut.body, high = (y - torso.low) / (torso.high - torso.low), along = (z - torso.back) / (torso.front - torso.back), collar = seat.neck[i];
    const hang = skirt ? ease(0.62, 0.3, high + roll * 0.06) * (1 - 0.6 * collar) : 0, ball = hip ? ease(0.95, 0.8, Math.hypot(Math.abs(x) - hip.x, y - hip.y, z - hip.z) / hip.far) : 0;
    let plain = mix(front ? mix(short, front, ease(0.5, 0.56, along + roll2 * 0.02)) : mix(short, Math.max(short, chest), ease(0.72, 0.95, along)), 24, ball);
    if (bun) plain = Math.max(plain, (bun.far - Math.hypot(Math.abs(x) - bun.x, y - bun.y, z - bun.z)) / mm);
    const gx = nx * (1 - hang * 0.5), gy = ny - 0.15 - hang * 1.5, gz = (nz - 0.45) * (1 - hang * 0.6), l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1e-9;
    add(share, gx / l, gy / l, gz / l, (mix(plain, long, collar) + hang * skirt) * mm, nx, ny, nz);
  }
  function addLeg(share, x, y, z, nx, ny, nz, high) {
    const leg = legs[(z > 0 ? 0 : 2) + (x > 0 ? 0 : 1)]; skin[0] = x; skin[1] = y; skin[2] = z;
    offAxis(leg, skin, axis); const t = axis[0]; if (cut.legs.own) return addOwn(share, high, mix(cut.legs.paw ?? cut.legs.share, cut.legs.share, ease(0.06, 0.2, t)), nx, ny, nz); foot = share * ease(0.8, 0.5, t); const far = axis[1], ox = axis[2], oz = axis[3], thick = mix(follow((leg.back && cut.legs.rear) || cut.legs.thick, t), cut.body.mm, ease(0.55, 1.05, t)) * mm; // 다리 위쪽은 몸털과 같은 길이로 이어진다
    let gx = ox * 0.8 + nx * 0.4, gy = -0.22, gz = oz * 0.8 + nz * 0.4; const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1e-9; gx /= l; gy /= l; gz /= l;
    const h = Math.max(Math.min(thick, 3 * mm), ((leg.thick + thick) * (1 - 0.18 * ease(0.12, 0, t)) - far) / Math.max(0.55, gx * ox + gz * oz));
    add(share, gx, gy, gz, Math.min(h, thick * 1.7), ox * 0.993, 0.119, oz * 0.993);
  }
  /** 얼굴: 살의 굴곡을 따라가지 않고 매끈한 한 겉면까지 채운다. 눈과 코에 가까울수록 짧게 두고 먼 쪽으로 눕힌다 */
  function addHead(share, x, y, z, nx, ny, nz) {
    const e = x * eyes[0][0] >= 0 ? eyes[0] : eyes[1], ex = x - e[0], ey = y - e[1], ez = z - e[2], eye = Math.sqrt(ex * ex + ey * ey + ez * ez), el = Math.sqrt(ex * ex + ey * ey + ez * ez * 0.16) || 1e-9;
    const dx = x - nose[0], dy = y - nose[1], dz = z - nose[2], tip = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9, near = (ease(3.2, 1.1, eye / body.eye) * 1.1) / el, snub = (ease(0.022, 0.008, tip) * 0.9) / tip;
    shape.read(x, y, z, field);
    const gl = Math.sqrt(field[1] ** 2 + field[2] ** 2 + field[3] ** 2) || 1e-9, lean = 0.6 / gl, deep = Math.max(0, -field[0]) / gl; // deep = 겉면까지 가장 가까운 거리
    let gx = field[1] * lean + nx * 0.5 + ex * near + dx * snub, gy = field[2] * lean + ny * 0.5 + ey * near + dy * snub - 0.12, gz = field[3] * lean + nz * 0.5 + ez * 0.4 * near + dz * snub; const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1e-9; gx /= l; gy /= l; gz /= l;
    let h = 0;
    for (let k = 0; k < 5; k++) { // 겉면까지의 거리만큼 나아가기를 되풀이한다
      h = clamp(h - field[0] / Math.max(0.35, gx * field[1] + gy * field[2] + gz * field[3]), 0, big * 2.6);
      shape.read(x + gx * h, y + gy * h, z + gz * h, field);
      if (Math.abs(field[0]) < 0.0004) break;
    }
    const most = Math.max(2 * mm, Math.min(h, deep * 1.35 + 1.5 * mm, Math.max(0, eye - body.eye * 1.05) * 1.15 + 1.2 * mm, Math.max(0, tip - 0.0075) * 1.3 + 1.5 * mm));
    if (most !== h) shape.read(x + gx * most, y + gy * most, z + gz * most, field);
    const fl = Math.sqrt(field[1] ** 2 + field[2] ** 2 + field[3] ** 2) || 1e-9;
    add(share, gx, gy, gz, most, field[1] / fl, field[2] / fl, field[3] / fl);
  }
  /** 귀: 귀 살을 감싼 납작한 타원(또는 공)의 겉면까지 */
  function addEar(share, x, y, z, nx, ny, nz) {
    const ear = ears[x > 0 ? 0 : 1];
    if (!ear) return add(share, nx, ny - 0.3, nz, cut.ears.mm * mm, nx, ny, nz);
    const { axes: a, half: [p, q, r], at } = ear, dx = x - at[0], dy = y - at[1], dz = z - at[2], u = a[0] * dx + a[1] * dy + a[2] * dz, v = a[3] * dx + a[4] * dy + a[5] * dz, w = a[6] * dx + a[7] * dy + a[8] * dz, U = u / (p * p), V = v / (q * q), W = w / (r * r);
    let ox = a[0] * U + a[3] * V + a[6] * W, oy = a[1] * U + a[4] * V + a[7] * W, oz = a[2] * U + a[5] * V + a[8] * W; const ol = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1e-9; ox /= ol; oy /= ol; oz /= ol;
    let gx = ox * 0.8 + nx * 0.4, gy = oy * 0.8 + ny * 0.4 - 0.25, gz = oz * 0.8 + nz * 0.4; const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1e-9; gx /= l; gy /= l; gz /= l;
    const e = a[0] * gx + a[1] * gy + a[2] * gz, f = a[3] * gx + a[4] * gy + a[5] * gz, g = a[6] * gx + a[7] * gy + a[8] * gz, A = (e / p) ** 2 + (f / q) ** 2 + (g / r) ** 2, B = e * U + f * V + g * W, C = u * U + v * V + w * W - 1, h = C < 0 ? (-B + Math.sqrt(B * B - A * C)) / A : 0;
    add(share, gx, gy, gz, clamp(h, 3 * mm, ear.most), C < 0 ? ox : nx, C < 0 ? oy : ny, C < 0 ? oz : nz);
  }
  function addTail(share, x, y, z, nx, ny, nz, roll) {
    const l = Math.sqrt(nx * nx + (ny + 0.1) ** 2 + nz * nz) || 1e-9, long = cut.tail.mm * mm;
    if (!pom) return add(share, nx / l, (ny + 0.1) / l, nz / l, long, nx, ny, nz);
    skin[0] = x; skin[1] = y; skin[2] = z; const on = ease(0.38, 0.5, tail.where(skin) + roll * 0.05); // 꼬리 끝에 동그란 공만 남긴다. 꼬리가 짧으면 공도 작다
    if (on < 1) add(share * (1 - on), nx / l, (ny + 0.1) / l, nz / l, long, nx, ny, nz);
    if (!on) return;
    const vx = x - pom.at[0], vy = y - pom.at[1], vz = z - pom.at[2], v2 = vx * vx + vy * vy + vz * vz, vl = Math.sqrt(v2) || 1e-9;
    let gx = (vx / vl) * 0.7 + nx * 0.4, gy = (vy / vl) * 0.7 + ny * 0.4, gz = (vz / vl) * 0.7 + nz * 0.4; const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1e-9; gx /= gl; gy /= gl; gz /= gl;
    const b = vx * gx + vy * gy + vz * gz;
    add(share * on, gx, gy, gz, Math.max(long, -b + Math.sqrt(Math.max(0, b * b - v2 + pom.far * pom.far))), vx / vl, vy / vl, vz / vl);
  }

  const { at, out, parts, high, deep, face, away, even } = seat, { keep = 1, loose = 0 } = cut.face;
  /** i번째 털이 컷의 겉면까지 자라야 하는 만큼과 방향을 tx~fz에 적는다 */
  function aim(i) {
    const q = i * 3, m = i * PARTS, x = at[q], y = at[q + 1], z = at[q + 2], nx = out[q], ny = out[q + 1], nz = out[q + 2], roll = dice(first + i), onHead = parts[m + 2] + (hidden ? parts[m + 3] : 0);
    tx = ty = tz = fx = fy = fz = foot = kept = 0; size = 1;
    if (parts[m] > 0) { if (cut.body.own) addOwn(parts[m], deep[i], cut.body.share, nx, ny, nz); else addBody(parts[m], i, x, y, z, nx, ny, nz, roll, dice2(first + i)); }
    if (parts[m + 1] > 0) addLeg(parts[m + 1], x, y, z, nx, ny, nz, deep[i]);
    if (onHead > 0) { if (shape) addHead(onHead, x, y, z, nx, ny, nz); else addOwn(onHead, deep[i], cut.face.share, nx, ny, nz); }
    if (!hidden && parts[m + 3] > 0) { if (cut.ears.own) addOwn(parts[m + 3], deep[i], cut.ears.share, nx, ny, nz); else addEar(parts[m + 3], x, y, z, nx, ny, nz); }
    if (parts[m + 4] > 0) { if (cut.tail.own) addOwn(parts[m + 4], deep[i], cut.tail.share, nx, ny, nz); else addTail(parts[m + 4], x, y, z, nx, ny, nz, roll); }
    return Math.sqrt(tx * tx + ty * ty + tz * tz) || 1e-9;
  }
  /** 귀와 꼬리는 몸과 따로 다듬는 자리라 잇지 않는다. 머리에서 얼굴과 떨어진 곳(away)과 다리 아래쪽(foot)은 이미 매끈한 한 겉면이다 */
  const apartOf = (m) => parts[m + 4] + (hidden ? 0 : parts[m + 3]);
  even.clear();
  for (let i = 0, step = Math.max(1, Math.floor(n / SOME)); i < n; i += step) if (root[i * 4 + 3] > 1 && apartOf(i * PARTS) < 0.5) even.add(at[i * 3], at[i * 3 + 1], at[i * 3 + 2], mix(aim(i), deep[i], shape ? face[i] * keep : 0));
  even.blend();

  return {
    result, wanting: 0,
    work(from, to) {
      for (let i = from; i < to; i++) {
        const o = i * 4, q = i * 3, m = i * PARTS, long = (root[o + 3] / 65535) * reach;
        if (long < 1e-5) continue;
        const nx = out[q], ny = out[q + 1], nz = out[q + 2], skull = parts[m + 2], onHead = skull + (hidden ? parts[m + 3] : 0), own = aim(i), same = Math.min(1, kept + (shape ? face[i] * keep : 0)), apart = Math.min(1, apartOf(m) + onHead * away[i] + foot);
        const bx = tx / own, by = ty / own, bz = tz / own, fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1e-9, goal = apart < 1 ? mix(even.read(at[q], at[q + 1], at[q + 2], own), own, apart) : own;

        // 원래 털 한 올: 겉면 쪽 높이(tall), 옆으로 누운 길이(side), 전체 길이(L)
        let L = 0, tall = 1e-6, side = 0, px = 0, py = 0, pz = 0;
        for (let k = 0, s = i * K; k < K; k++, s++) {
          const v = pts[s], a = ((v & 511) / 255 - 1) * long, b = (((v >>> 9) & 511) / 255 - 1) * long, c = (((v >>> 18) & 511) / 255 - 1) * long, up = a * bx + b * by + c * bz;
          if (k) L += Math.sqrt((a - px) ** 2 + (b - py) ** 2 + (c - pz) ** 2);
          path[k * 3] = px = a; path[k * 3 + 1] = py = b; path[k * 3 + 2] = pz = c;
          tall = Math.max(tall, up); side = Math.max(side, a * a + b * b + c * c - up * up);
        }
        side = Math.sqrt(Math.max(1e-12, side));

        // 털을 새로 만들지 않고 원래 털의 모양을 줄이거나 키운다. 그래서 눕고 굽은 결과 뭉치가 그대로 남는다. 둘레보다 높고 낮던 차이도 남긴다
        const limit = Math.min(reach * LONGEST, Math.max(L * LONGER, (skull + parts[m + 3]) * coat.face * 0.95)), want = Math.min(goal * Math.min(1.1, 0.25 + 0.8 * high[i]) * (1 + loose * onHead * dice2(first + i) ** 2), look.only ? tall : Infinity), lie = parts[m] * ease(2, 4, side / tall), have = mix(Math.min(want, limit, lie > 0 ? mix(Math.max(want, tall), tall, lie) : Infinity), tall * size, same); // 몸에 누워 흐르는 긴 털은 세우지 않고 누운 채로 짧게 자른다
        if (goal > limit && same < 0.5 && !look.only) this.wanting++;
        result.left[i] = Math.min(1, have / tall); // 부풀린 털의 그림자까지 키우면 이마가 그늘에 덮인다
        const round = pom ? 1 - 0.7 * parts[m + 4] : 1, grow = Math.min(have / tall, STRETCH), lift = have - tall * grow, over = mix(Math.min(grow, 1, (Math.max(have, goal * lie) * FLAT * round) / side, onHead > 0.5 ? Math.sqrt(2 * big * BULGE) / side : 1, lift > 0 ? Math.max(ASIDE, have * 0.5) / side : 1), size, same), bend = Math.max(0, Math.min(have / tall, WAVY) - grow) * Math.min(1, (tall * 3) / have) * (1 - same), ex = path[K * 3 - 3], ey = path[K * 3 - 2], ez = path[K * 3 - 1];
        let far = 1e-6;
        for (let k = 0, d = 0; k < K; k++, d += 3) {
          const g = k / (K - 1), a = path[d], b = path[d + 1], c = path[d + 2], up = a * bx + b * by + c * bz, rise = Math.max(0, up) * (grow - over) + lift * g * (1.45 - 0.45 * g), X = a * over + bx * rise + (a - ex * g) * bend, Y = b * over + by * rise + (b - ey * g) * bend, Z = c * over + bz * rise + (c - ez * g) * bend;
          made[d] = X; made[d + 1] = Y; made[d + 2] = Z;
          far = Math.max(far, Math.abs(X), Math.abs(Y), Math.abs(Z));
        }
        far = Math.min(far, reach);
        const unitOf = 255 / far, calm = (hidden ? mix(0.3, 0.9, parts[m + 3]) : 0.3) * (1 - same); // 머리에 묻은 귀는 귀 둘레의 그늘까지 없애야 귀의 테두리가 안 보인다
        for (let k = 0, d = 0, h = i * K; k < K; k++, d += 3, h++) {
          const t = k / (K - 1), dark = Math.round(mix(pts[h] >>> 27, 31 * (0.72 + 0.25 * t * (1.24 - 0.24 * t)), calm)), a = clamp(Math.round(made[d] * unitOf + 255), 0, 510), b = clamp(Math.round(made[d + 1] * unitOf + 255), 0, 510), c = clamp(Math.round(made[d + 2] * unitOf + 255), 0, 510);
          result.pts[h] = (a | (b << 9) | (c << 18) | (dark << 27)) >>> 0;
        }
        const l = Math.sqrt(nor[o] ** 2 + nor[o + 1] ** 2 + nor[o + 2] ** 2) || 1e-9, turn = (1 - same) * Math.min(1, skull * 0.5 + parts[m + 3] * (hidden ? 1 : 0.8) + parts[m + 4] * 0.8), sx = (fx / fl - nx) * turn + nor[o] / l, sy = (fy / fl - ny) * turn + nor[o + 1] / l, sz = (fz / fl - nz) * turn + nor[o + 2] / l, sl = 127 / (Math.sqrt(sx * sx + sy * sy + sz * sz) || 1e-9);
        result.nor[o] = Math.round(sx * sl); result.nor[o + 1] = Math.round(sy * sl); result.nor[o + 2] = Math.round(sz * sl); result.nor[o + 3] = mix(nor[o + 3], 100, calm);
        result.root[o + 3] = clamp(Math.round((far / reach) * 65535), 1, 65535);
      }
    },
  };
}
