// 헐렁한 옷의 남는 천이 몸보다 늦게 따라오고, 출렁이다 가라앉게 한다. 얼마나 움직일 수 있는지는 옷을 만들 때 재 둔다(slack.js).
// 천의 매듭마다 "몸을 그대로 따라갔을 때의 자리"에 용수철로 매고, 이웃한 매듭끼리도 당기게 해서 흔들림이 물결처럼 번진다.
// 몸에서 벗어나는 거리는 남는 천만큼을 넘지 못하므로, 아무리 세게 털어도 옷이 몸속으로 들어가거나 날아가지 않는다.
import * as THREE from "three";
import { TIES, WIDTH } from "./slack.js";

const PULL = [620, 150]; // 제자리로 당기는 힘. 맞는 자리, 아주 헐렁한 자리
const CALM = [17, 4.6]; // 가라앉는 빠르기. 맞는 자리, 아주 헐렁한 자리
const LINK = 900; // 이웃한 매듭끼리 당기는 힘. 크면 물결이 빨리 번진다
const SMOOTH = 9; // 이웃한 매듭과 빠르기가 같아지는 정도. 잔떨림을 없앤다
const WIND = 1.1; // 움직일 때 천이 공기에 밀려 뒤로 처지는 정도
const TURN = 0.5; // 사용자가 강아지를 돌릴 때 천이 밀리는 정도. 강아지가 도는 것이 아니라 카메라가 도는 것이라 따로 셈한다
const FASTEST = 7; // 사용자가 아주 빨리 돌려도 이만큼(라디안/초)까지만 본다
const LONGEST = 1 / 110; // 한 번에 셈하는 가장 긴 시간(초). 더 길면 물결이 터져 나간다
const JUMP = 0.3; // 한 장면에 이보다 멀리(m) 옮겨 가면 흔들림을 처음부터 다시 한다
const STRIDE = [0.3, 0.5, 0.4]; // 걸을 때 남는 천의 몫(몸 쪽, 바깥, 옆). 다리가 천을 밀고 당겨서 서 있을 때보다 덜 남는다
const SHADE = 1.25; // 물결의 굴곡이 빛에 드러나는 정도

// 천이 밀려 좁아진 만큼 비스듬한 주름이 잡혔다가 펴진다. 주름은 두 갈래(목 쪽으로 오르는 것, 내리는 것)이고 간격은 일정하지 않다
const SLANT = Math.SQRT1_2;
const FOLDS = [1, -1]; // 주름이 늘어선 쪽: (앞뒤로 SLANT, 위아래로 SLANT * 이 값)
const DEEP = 0.3; // 좁아진 만큼에 견준 주름의 높이. 주름 간격의 몫이다
const FLAT = 0.004; // 이만큼 좁아진 것은 거의 주름이 안 진다
const TALL = 0.0048; // 가장 높은 주름(m)

export const swingUniforms = () => ({
  uSwing: { value: null }, // 첫 줄 = 매듭마다 옮길 거리, 둘째 줄 = 겉을 보는 방향의 차이. 네 번째 값은 두 갈래 주름의 높이(m)
  uTies: { value: null }, // 옷의 점마다 따라가는 매듭 넷과 저마다의 몫
  uSwings: { value: 0 }, // 흔들리는 옷이면 주름 사이의 간격(m), 아니면 0
});

export const SWING_GLSL = /* glsl */ `
uniform highp sampler2D uSwing, uTies; uniform float uSwings;
// 옷의 점 id를 남는 천의 흔들림만큼 옮긴다. rest·nor = 서 있을 때의 자리와 겉을 보는 방향, A = 뼈의 행렬
void swung(int id, vec3 rest, vec3 nor, mat3x4 A, inout vec3 p, inout vec3 face) {
  int n = id * ${TIES}; vec4 k = texelFetch(uTies, ivec2(n % ${WIDTH}, n / ${WIDTH}), 0), w = texelFetch(uTies, ivec2((n + 1) % ${WIDTH}, (n + 1) / ${WIDTH}), 0), go = vec4(0.), turn = vec4(0.);
  for (int q = 0; q < 4; q++) { int at = int(k[q] + .5); go += texelFetch(uSwing, ivec2(at, 0), 0) * w[q]; turn += texelFetch(uSwing, ivec2(at, 1), 0) * w[q]; }
  face = normalize(face); p += go.xyz; float per = 6.2832 / uSwings, bend = .9 * sin(rest.z * 31. + rest.y * 17.) + .7 * sin(rest.y * 43. - rest.z * 13.); vec3 up = face, slope = vec3(0.);
  for (int q = 0; q < 2; q++) {
    float tall = q == 0 ? go.w : turn.w; vec3 way = vec3(0., q == 0 ? ${SLANT} : -${SLANT}, ${SLANT}) * per; if (tall < 1e-5) continue;
    float at = dot(rest, way) + (q == 0 ? bend : -bend); p += up * tall * (sin(at) + .7); slope += vec4(way - nor * dot(way, nor), 0.) * A * tall * cos(at);
  }
  face += turn.xyz - slope;
}`;

const held = (x, most) => (most > 1e-6 ? most * Math.tanh(x / most) : 0);

/** 매듭마다 두 갈래 주름이 늘어선 쪽을, 옷감의 가로(이웃한 칸)와 세로(이웃한 줄)로 나눈 몫 */
function foldWays({ pos, beside }) {
  const ways = new Float32Array((pos.length / 3) * 4);
  for (let k = 0; k < pos.length / 3; k++)
    FOLDS.forEach((up, q) => {
      const part = (i, j) => {
        const [x, y, z] = [0, 1, 2].map((a) => pos[j * 3 + a] - pos[i * 3 + a]);
        return (SLANT * (up * y + z)) / (Math.hypot(x, y, z) || 1);
      };
      const [l, r, u, d] = beside.subarray(k * 4, k * 4 + 4);
      ways.set([part(l, r), part(u, d)], k * 4 + q * 2);
    });
  return ways;
}

/** @param slack makeSlack의 결과 */
export function createSwing(slack, U) {
  const { pos, nor, bone, wgt, room, loose, beside, same, seams, ties, fold } = slack,
    n = pos.length / 3,
    goal = new Float32Array(n * 3), // 몸을 그대로 따라갔을 때의 자리
    last = new Float32Array(n * 3),
    out = new Float32Array(n * 3),
    off = new Float32Array(n * 3), // 그 자리에서 벗어난 거리
    speed = new Float32Array(n * 3), // 벗어난 거리가 바뀌는 빠르기
    next = new Float32Array(n * 3),
    push = new Float32Array(n * 3), // 몸이 움직여 생긴, 이번 장면의 빠르기 변화
    was = new Float32Array(n * 3), // 앞 장면에서 몸이 움직인 빠르기
    data = new Float32Array(n * 2 * 4),
    moves = data.subarray(0, n * 4), // 첫 줄
    turns = data.subarray(n * 4), // 둘째 줄
    picture = new THREE.DataTexture(data, n, 2, THREE.RGBAFormat, THREE.FloatType),
    map = new THREE.DataTexture(ties, WIDTH, ties.length / 4 / WIDTH, THREE.RGBAFormat, THREE.HalfFloatType),
    pulls = loose.map((v) => PULL[0] * (PULL[1] / PULL[0]) ** v),
    calms = loose.map((v) => CALM[0] * (CALM[1] / CALM[0]) ** v),
    ways = foldWays(slack),
    flips = new Float32Array(n); // 이웃으로 잰 방향이 겉을 보면 1, 속을 보면 -1
  let isNew = true,
    turned = 0;
  map.needsUpdate = true;

  /** 이웃한 매듭 넷으로 겉을 보는 방향을 잰다. moved = 흔들린 거리를 더할지 */
  const a = [0, 0, 0],
    span = (i, j, q, moved) => goal[j * 3 + q] - goal[i * 3 + q] + (moved ? data[j * 4 + q] - data[i * 4 + q] : 0);
  function facing(k, moved) {
    const b = k * 4,
      l = beside[b],
      r = beside[b + 1],
      u = beside[b + 2],
      d = beside[b + 3],
      x0 = span(l, r, 0, moved),
      x1 = span(l, r, 1, moved),
      x2 = span(l, r, 2, moved),
      y0 = span(u, d, 0, moved),
      y1 = span(u, d, 1, moved),
      y2 = span(u, d, 2, moved);
    a[0] = x1 * y2 - x2 * y1;
    a[1] = x2 * y0 - x0 * y2;
    a[2] = x0 * y1 - x1 * y0;
    const long = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1;
    for (let q = 0; q < 3; q++) a[q] /= long;
    return a;
  }

  /** 천이 비스듬히 좁아진 만큼 주름의 높이를 정한다 */
  function crease(k) {
    const b = k * 4,
      [l, r, u, d] = [beside[b], beside[b + 1], beside[b + 2], beside[b + 3]];
    let uu = 0, vv = 0, uv = 0, UU = 0, VV = 0, UV = 0; // 흔들리기 앞과 뒤에 이웃한 매듭 사이의 길이와 벌어진 각도
    for (let q = 0; q < 3; q++) {
      const a0 = span(l, r, q, false), b0 = span(u, d, q, false), a1 = span(l, r, q, true), b1 = span(u, d, q, true);
      uu += a0 * a0; vv += b0 * b0; uv += a0 * b0; UU += a1 * a1; VV += b1 * b1; UV += a1 * b1;
    }
    const wide = uu ? (UU - uu) / (2 * uu) : 0,
      tall = vv ? (VV - vv) / (2 * vv) : 0,
      skew = uu && vv ? (UV - uv) / Math.sqrt(uu * vv) : 0,
      most = Math.min(TALL, room[k * 3 + 1] * 0.7);
    for (let q = 0; q < 2; q++) {
      const a = ways[k * 4 + q * 2], c = ways[k * 4 + q * 2 + 1],
        less = Math.max(0, -(a * a * wide + a * c * skew + c * c * tall)); // 이 쪽으로 좁아진 몫
      data[(q * n + k) * 4 + 3] = held((Math.sqrt(less + FLAT) - Math.sqrt(FLAT)) * DEEP * fold, most);
    }
  }

  /** 몸을 그대로 따라갔을 때의 자리와 방향 */
  function carry(now) {
    for (let k = 0; k < n; k++) {
      const o = k * 3,
        w0 = wgt[o],
        w1 = wgt[o + 1],
        w2 = Math.max(0, 1 - w0 - w1),
        b0 = bone[k * 4] * 12,
        b1 = bone[k * 4 + 1] * 12,
        b2 = bone[k * 4 + 2] * 12;
      for (let q = 0; q < 3; q++) {
        const r = q * 4,
          m0 = now[b0 + r] * w0 + now[b1 + r] * w1 + now[b2 + r] * w2,
          m1 = now[b0 + r + 1] * w0 + now[b1 + r + 1] * w1 + now[b2 + r + 1] * w2,
          m2 = now[b0 + r + 2] * w0 + now[b1 + r + 2] * w1 + now[b2 + r + 2] * w2;
        goal[o + q] = m0 * pos[o] + m1 * pos[o + 1] + m2 * pos[o + 2] + now[b0 + r + 3] * w0 + now[b1 + r + 3] * w1 + now[b2 + r + 3] * w2;
        out[o + q] = m0 * nor[o] + m1 * nor[o + 1] + m2 * nor[o + 2];
      }
    }
  }

  function start() {
    last.set(goal);
    for (const list of [off, speed, was, data]) list.fill(0);
    for (let k = 0; k < n; k++) {
      const [x, y, z] = facing(k, false);
      flips[k] = x * out[k * 3] + y * out[k * 3 + 1] + z * out[k * 3 + 2] < 0 ? -1 : 1;
    }
    isNew = false;
  }

  /** 겹친 매듭은 함께, 소매의 솔기는 몸판과 함께 움직인다. list에는 매듭마다 값이 size개씩 들어 있다 */
  function join(list, size) {
    for (let q = 0; q < size; q++) {
      for (let i = 0; i < same.length; i += same[i] + 1) {
        let sum = 0;
        for (let m = 1; m <= same[i]; m++) sum += list[same[i + m] * size + q] / same[i];
        for (let m = 1; m <= same[i]; m++) list[same[i + m] * size + q] = sum;
      }
      for (const { knot, near, part } of seams) {
        let sum = 0;
        for (let m = 0; m < near.length; m++) sum += list[near[m] * size + q] * part[m];
        list[knot * size + q] = sum;
      }
    }
  }

  function step(share, h) {
    for (let k = 0; k < n; k++) {
      const o = k * 3,
        b = k * 4;
      const left = beside[b] * 3,
        right = beside[b + 1] * 3,
        up = beside[b + 2] * 3,
        down = beside[b + 3] * 3;
      for (let q = 0; q < 3; q++) {
        const at = off[o + q],
          v = speed[o + q],
          pull = off[left + q] + off[right + q] + off[up + q] + off[down + q] - 4 * at,
          drag = speed[left + q] + speed[right + q] + speed[up + q] + speed[down + q] - 4 * v;
        next[o + q] = v + push[o + q] * share + (pull * LINK + drag * SMOOTH - at * pulls[k] - v * calms[k]) * h;
      }
    }
    speed.set(next);
    join(speed, 3);
    for (let o = 0; o < n * 3; o++) off[o] += speed[o] * h;
  }

  /** 벗어난 거리를 남는 천 안으로 줄여 화면에 넘긴다 */
  function show(walk) {
    const [near, wide, along] = STRIDE.map((v) => 1 + (v - 1) * walk);
    for (let k = 0; k < n; k++) {
      const o = k * 3,
        long = Math.sqrt(out[o] ** 2 + out[o + 1] ** 2 + out[o + 2] ** 2) || 1,
        x = out[o] / long,
        y = out[o + 1] / long,
        z = out[o + 2] / long,
        up = off[o] * x + off[o + 1] * y + off[o + 2] * z,
        sx = off[o] - x * up,
        sy = off[o + 1] - y * up,
        sz = off[o + 2] - z * up,
        side = Math.sqrt(sx * sx + sy * sy + sz * sz),
        far = up < 0 ? held(up, room[o] * near) : held(up, room[o + 1] * wide),
        keep = side > 1e-7 ? held(side, room[o + 2] * along) / side : 0;
      data[k * 4] = x * far + sx * keep;
      data[k * 4 + 1] = y * far + sy * keep;
      data[k * 4 + 2] = z * far + sz * keep;
    }
    join(moves, 4);
    for (let k = 0; k < n; k++) {
      const much = SHADE * flips[k],
        o = (n + k) * 4,
        still = facing(k, false);
      for (let q = 0; q < 3; q++) data[o + q] = -still[q] * much;
      const moved = facing(k, true);
      for (let q = 0; q < 3; q++) data[o + q] += moved[q] * much;
      crease(k);
    }
    join(moves, 4);
    join(turns, 4);
    picture.needsUpdate = true;
  }

  return {
    /**
     * @param now 뼈마다의 행렬(motion.js)
     * @param turn 사용자가 강아지를 돌리는 빠르기(도/초), at = 강아지가 서 있는 자리 { x, z }, walk = 걷는 정도 0~1
     */
    update(now, dt, turn, at, walk = 0) {
      carry(now);
      if (isNew || Math.hypot(goal[0] - last[0], goal[1] - last[1], goal[2] - last[2]) > JUMP) start();
      if (!dt) return;
      const spin = Math.max(-FASTEST, Math.min(FASTEST, (turn * Math.PI) / 180)) * TURN,
        jolt = spin - turned;
      turned = spin;
      for (let k = 0; k < n; k++)
        for (let q = 0, o = k * 3; q < 3; q++) {
          const went = (goal[o + q] - last[o + q]) / dt,
            arm = q === 1 ? 0 : q ? -(goal[o] - at.x) : goal[o + 2] - at.z; // 세로축으로 돌 때 이 점이 가는 쪽
          push[o + q] = was[o + q] - went - jolt * arm - (went + spin * arm) * WIND * dt;
          was[o + q] = went;
        }
      last.set(goal);
      U.uSwings.value = fold;
      const steps = Math.ceil(dt / LONGEST);
      for (let i = 0; i < steps; i++) step(1 / steps, dt / steps);
      show(walk);
    },
    /** 흔들림을 셈하지 않고 몸만 따라가게 한다. 다시 update를 부르면 가만히 있던 것처럼 이어 간다 */
    rest() {
      isNew = true;
      U.uSwings.value = 0;
    },
    /** 셰이더에 넘긴다 */
    put() {
      U.uSwing.value = picture;
      U.uTies.value = map;
      U.uSwings.value = fold;
    },
    dispose() {
      picture.dispose();
      map.dispose();
      U.uSwing.value = U.uTies.value = null;
      U.uSwings.value = 0;
    },
  };
}
