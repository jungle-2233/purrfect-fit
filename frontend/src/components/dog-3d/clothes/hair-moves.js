// 핥거나 걸을 때 털이 옷에 잘리는 정도. 고개를 숙이면 옷의 목이 벌어져 서 있을 때 가려져 있던 목털이 보이고, 다리를 뻗으면 털이 옷을 뚫는 자리가 바뀐다.
import { clamp, mix } from "./grid.js";
import { rimDistance } from "./cloth-grid.js";

export const NEAR = 0.05; // 옷이 열린 가장자리에서 이만큼(m) 안에 뿌리가 있는 털만 본다. 더 깊은 털은 움직여도 옷에 덮여 있다
const REACH = 0.025; // 옷 밖의 털은 옷이 움직여도 이보다(m) 멀리 있던 옷에는 닿지 않는다
const BESIDE = 12; // 옆 털의 값을 따라 쓸 때 조금 더 자르는 정도(0~255)
const LEAVE = [0.014, 0.03]; // 움직인 자세에서도 가장자리에서 이보다 깊이 덮인 털은 안 보인다. 서 있을 때 가려진 털, 보이던 털
const SKIP = 2; // 털 한 올의 점을 이만큼씩 건너뛰며 본다. 점의 수(9)에서 1을 뺀 값을 나눌 수 있어야 한다
const TIP = 1.3; // 털끝의 토막을 몇 배로 뻗어 보는지
const UNDER = 0.003; // 옷 밑의 털은 옷에 닿기 이만큼 전에 자른다

/**
 * @param shapes 자세마다 { now: 뼈마다의 행렬, grid: 그 자세의 옷(cloth-grid.js) }. lick, reach, push, kick(moves.js)
 * @param rims 서 있을 때 옷이 열린 가장자리의 점들
 * @returns 털 한 올이 [핥을 때, 걷는 다리가 앞으로 갔을 때, 몸 밑을 지날 때, 뒤로 갔을 때] 잘리는 정도를 out[b]부터 적는 함수. 서 있을 때 잘리는 정도(hide)가 기본이다
 */
export function furMoves(body, { lick, reach, push, kick }, rims) {
  const S = body.scale,
    { fur, meta } = body.dog,
    K = meta.K,
    middle = body.at([0, 0.2, -0.03])[2],
    names = meta.bones.map((b) => b.name),
    twin = names.map((name) => {
      const other = name.endsWith("R") ? names.indexOf(`${name.slice(0, -1)}L`) : -1;
      return other < 0 ? names.indexOf(name) : other;
    }), // 오른쪽 뼈마다 왼쪽의 짝
    A = new Float32Array(12),
    ahead = [reach, kick, push], // 다리가 앞으로 갔을 때, 몸 밑을 지날 때, 뒤로 갔을 때(moves.js와 같은 순서). 앞다리 쪽
    astern = [push, reach, kick], // 뒷다리 쪽
    a = [0, 0, 0],
    q = [0, 0, 0];
  /** 뼈를 따라 옮긴다 */
  const carry = (x, y, z, to) => {
    for (let k = 0; k < 3; k++) to[k] = A[k * 4] * x + A[k * 4 + 1] * y + A[k * 4 + 2] * z + A[k * 4 + 3];
  };
  /** 자세 하나에서 잘리는 정도(0~255). 가장자리에서 leave보다 깊이 덮이면 안 보인다. side = -1이면 좌우를 뒤집어 본다. 걷는 자세는 왼쪽 다리에 맞춰 두었다 */
  function cutAt({ now, grid }, b, P, N, len, leave, side = 1) {
    const w0 = fur.wgt[b] / 255,
      w1 = fur.wgt[b + 1] / 255;
    for (let j = 0; j < 12; j++) A[j] = 0;
    for (let k = 0; k < 3; k++) {
      const w = k === 0 ? w0 : k === 1 ? w1 : Math.max(0, 1 - w0 - w1);
      if (!w) continue;
      const o = (side < 0 ? twin[fur.bone[b + k]] : fur.bone[b + k]) * 12;
      for (let j = 0; j < 12; j++) A[j] += now[o + j] * w;
    }
    // 몸이 기울면 털은 아래로 처진다(dog.js의 셰이더와 같다)
    const droop = mix(0.05, 0.62, fur.bone[b + 3] / 255) * len,
      fallX = A[1],
      fallY = A[5] - 1,
      fallZ = A[9];
    carry(P[0] * side, P[1], P[2], a);
    const x = a[0],
      y = a[1],
      z = a[2];
    // 화면에 그리는 털도 점을 하나씩 건너뛰며 잇는다(dog.js의 SOME)
    for (let k = SKIP; k < K; k += SKIP) {
      carry(P[k * 3] * side, P[k * 3 + 1], P[k * 3 + 2], q);
      const sag = droop * (k / (K - 1)) ** 2;
      q[0] += fallX * sag;
      q[1] += fallY * sag;
      q[2] += fallZ * sag;
      // 털끝은 조금 더 뻗어 본다. 옷에 닿을 듯한 털도 잘라야 움직일 때 삐져나오지 않는다
      const more = k === K - 1 ? TIP : 1,
        t =
          more *
          grid.cross(a[0], a[1], a[2], mix(a[0], q[0], more), mix(a[1], q[1], more), mix(a[2], q[2], more));
      if (t >= 0) {
        if (grid.hit.out && grid.hit.rim > leave) return 255;
        return cut((k - SKIP + SKIP * t) / (K - 1) - (grid.hit.out ? UNDER / len : 0));
      }
      for (let n = 0; n < 3; n++) a[n] = q[n];
    }
    // 옷에 닿지 않는 짧은 털: 바로 위에 옷이 깊이 덮고 있으면 안 보인다
    const far = (0.03 * S) / len,
      up = (o) => (A[o] * N[0] * side + A[o + 1] * N[1] + A[o + 2] * N[2]) * far;
    return grid.cross(x, y, z, x + up(0), y + up(4), z + up(8)) >= 0 && grid.hit.rim > leave ? 255 : 0;
  }
  return (b, P, N, len, hide, out, rim) => {
    const front = P[2] > middle,
      left = P[0] >= 0,
      i = b / 4;
    out[b] = out[b + 1] = out[b + 2] = out[b + 3] = hide;
    const far = hide < 255 ? Math.min(NEAR * S, len + REACH * S) : NEAR * S;
    if ((rim ?? rimDistance(rims, P[0], P[1], P[2])) > far) return;
    // 나중에 더 심은 털(animated/grow.js)은 바로 옆의 따라 한 털과 거의 같은 자리에서 잘린다
    if (fur.like && i >= fur.n - fur.like.length) {
      const from = fur.like[i - fur.n + fur.like.length] * 4;
      for (let k = 0; k < 4; k++) out[b + k] = out[from + k] && Math.min(255, out[from + k] + BESIDE);
      return;
    }
    const leave = LEAVE[hide < 255 ? 1 : 0] * S;
    out[b] = cutAt(lick, b, P, N, len, leave);
    // 걷는 동안은 셋 가운데 가장 많이 잘리는 쪽으로 그리므로(dog.js의 hidden), 이미 안 보이면 더 볼 것이 없다
    const steps = front ? ahead : astern;
    for (let k = 0; k < 3; k++)
      out[b + 1 + k] = k && out[b + k] === 255 ? 255 : cutAt(steps[k], b, P, N, len, leave, left ? 1 : -1);
  };
}

/** 남길 길이의 몫(0~1)을 잘리는 정도(0~255)로 바꾼다 */
export const cut = (keep) => (keep < 0.06 ? 255 : Math.round(255 * (1 - clamp(keep, 0, 1))));
