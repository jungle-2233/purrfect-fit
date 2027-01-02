// 옷에 닿는 털을 찾아 자르거나 눕힌다. 옷의 실제 모양과 견주므로 옷의 종류나 품종이 달라도 그대로 쓴다.
import { fringeOf } from "./beard.js";
import { deep, FREE, freeOf } from "./cover.js";
import { drape } from "./drape.js";
import { faceHair } from "./face-hair.js";
import { clamp, length3, mix, smooth } from "./grid.js";
import { cut, NEAR } from "./hair-moves.js";
import { REACH } from "./squeeze.js";
import { straighten } from "./straight.js";

const LIT = 26; // 옷 위에 눕힌 털끝의 밝기(0~31, 31 = 그늘 없음)
const OVER = [0.004, 0.014]; // 목이나 다리의 털이 옷 가장자리를 넘어 덮는 길이(m). 털마다 이 사이에서 고른다
const OVER_SLIM = 0.0025; // 끈처럼 가는 것은 이만큼만(m) 덮는다. 옷처럼 덮으면 끈이 털에 다 묻힌다
const SHORT = [0.012, 0.028]; // 털이 이보다 짧으면(m) 옷 위로 넘어오지 않고 옷깃 앞에서 멈춘다. 넘어오면 옷깃이 털 사이로 토막토막 비친다
const PAST = [0.002, 0.007]; // 수염과 귀털이 끝나는 높이보다 아래에서 옷에 걸친 털은 이만큼만 넘어온다
const HANG = 0.04; // 턱털에서 안쪽으로 이만큼(m) 안에 옷이 있으면 옷 위에 걸친 것이다
const SKIM = 0.004; // 옷 밑의 털이 옷에 이만큼(m)보다 가까우면 바짝 붙은 것이다
const TUCK = 0.035; // 밑단 안쪽 이만큼(m)까지의 긴 털은 옷 밑에 눌렸다가 밑단 밖으로 나온다
const HOODED = 0.005; // 쓴 모자 안에서 얼굴 둘레로부터 이보다(m) 깊은 목과 머리의 털은 어떤 자세에서도 안 보인다. 모자가 몸판에 이어져 있어서 볼 틈이 없다
const SLACK = 0.004; // 털의 길이와 가장자리까지의 거리를 견줄 때 봐주는 오차(m)
const MARGIN = 0.008; // 눕히면 털끝이 이만큼(m)까지는 더 나갈 수 있다고 본다
const DRAWN = [2, 3, 5, 6, 8]; // 화면에 털을 그릴 때 잇는 점(dog.js의 SOME). 뿌리는 뺐다
const ROOTS = [8, 204]; // 뿌리에서 어디까지 옷 밑인지(0~1)를 적는 값. 털끝까지 옷 밑이면 255다. dog.js의 under와 같다
const FADE = 0.15; // 옷 밑에 둔 털은 이만큼에 걸쳐 앞으로 나온다. dog.js의 under와 같다
const BESIDE = 0.12; // 옷 바로 옆에서 자란 털은 뿌리에서 이만큼을 옷 밑으로 본다

/**
 * from번째부터 to번째 앞까지의 털마다 out에 네 값(0~255)을 적는다.
 * [잘리는 정도(255 = 안 보임), 옷 위에 눕힌 털인지, 옷 가장자리에 붙어 그늘지는 정도, 옷 밑에서 자란 털이 어디까지 옷 밑인지]
 * @param laid 화면에 그릴 털의 모양(fur.pts와 같은 형식). 옷 위에 눕힌 털은 여기에 새 모양을 적는다
 * @param moves { mark, out } 움직일 때 잘리는 정도를 out에 적는 함수(hair-moves.js)
 * @param press 털마다 뿌리가 작은 옷에 눌려 들어가거나 밀려 나온 거리(-127~127)를 적는 곳(squeeze.js)
 * @param look { curl, long } 사진에서 읽은 곱슬함과 털 길이. 기본은 둘 다 1
 */
export function fitFur(body, grid, cover, fur, laid, moves, look, out, press, from, to) {
  const { meta, reach } = body.dog,
    { root, bone, wgt, pts, nor } = fur,
    K = meta.K,
    [lx, ly, lz] = meta.lo,
    [sx, sy, sz] = meta.size,
    { lo, hi } = grid,
    free = meta.bones.map((b) => FREE.test(b.name)),
    apart = freeOf(body), // 옷에 안 덮이는 뼈. 모자를 쓰면 머리는 빠진다
    crown = meta.bones.map((b) => Boolean(body.hooded) && b.name === "head"),
    tucked = meta.bones.map((b) => Boolean(body.hooded) && b.name.startsWith("ear")), // 쓴 모자 안에 들어간 귀
    tail = meta.bones.map((b) => b.name.startsWith("tail")),
    chin = meta.bones.map((b) => /^(head|jaw|ear|neck)/.test(b.name)),
    trunk = meta.bones.map((b) => /^(pelvis|spine|chest|thigh)/.test(b.name)),
    limb = meta.bones.map((b) => /^(upper|fore)/.test(b.name)),
    hood = body.hooded ? faceHair(body, grid) : null,
    fringe = fringeOf(body), // 수염과 귀털이 옷 위에서 끝나는 모양
    P = new Float64Array(K * 3), // 털의 점들
    was = new Float64Array(K * 3),
    inner = [0, 0, 0],
    N = [0, 0, 0];
  /** 옷 가장자리를 넘어 덮는 길이(m). pick = 털마다 다른 값(0~1) */
  const over = (pick) => (body.slim ? OVER_SLIM * pick : mix(...OVER, pick));
  let where = 0; // 옷을 만난 자리(점 번호)
  /** 뿌리부터 따라가며 처음 만나는 옷. 0 = 안 만남, 1 = 안에서 밖으로, -1 = 밖에서 안으로 */
  function meet() {
    let ax = P[0],
      ay = P[1],
      az = P[2];
    for (let k = 1; k < K; k++) {
      const bx = P[k * 3],
        by = P[k * 3 + 1],
        bz = P[k * 3 + 2],
        t = grid.cross(ax, ay, az, bx, by, bz);
      if (t >= 0) {
        where = k - 1 + t;
        return grid.hit.out ? 1 : -1;
      }
      ax = bx;
      ay = by;
      az = bz;
    }
    return 0;
  }
  /** 화면에 그리는 모양대로 따라가며 처음 만나는 옷까지의 길이(0~1). 안 만나면 1 */
  function drawn(keep) {
    let ax = P[0],
      ay = P[1],
      az = P[2];
    for (let n = 0; n < DRAWN.length; n++) {
      const point = DRAWN[n],
        u = (point / 8) * (K - 1) * keep,
        k = Math.min(K - 2, u | 0),
        o = k * 3,
        ex = mix(P[o], P[o + 3], u - k),
        ey = mix(P[o + 1], P[o + 4], u - k),
        ez = mix(P[o + 2], P[o + 5], u - k),
        steps = Math.max(1, Math.ceil(length3(ex - ax, ey - ay, ez - az) / 0.006)),
        fx = ax,
        fy = ay,
        fz = az;
      for (let q = 1; q <= steps; q++) {
        const bx = mix(fx, ex, q / steps),
          by = mix(fy, ey, q / steps),
          bz = mix(fz, ez, q / steps);
        if (grid.cross(ax, ay, az, bx, by, bz) >= 0) {
          const before = n ? DRAWN[n - 1] : 0;
          return (keep * mix(before, point, (q - 1) / steps)) / 8;
        }
        ax = bx;
        ay = by;
        az = bz;
      }
    }
    return 1;
  }
  /** 그린 모양이 옷을 스치면 닿기 전까지만 남긴다. */
  function trim(b) {
    for (let n = 0; n < 3 && out[b] < 255; n++) {
      const keep = 1 - out[b] / 255,
        reach = drawn(keep);
      if (reach >= keep) return;
      out[b] = cut(Math.min(reach, keep * 0.9));
    }
  }
  /** 끝까지 옷 밑에 있는 털은 옷에 바짝 붙기 전까지만 남긴다. 화면에 그리는 곡선은 점 사이에서 조금 부풀어 옷을 뚫는다 */
  function skim(b, n, len) {
    const near = (SKIM * body.scale) / len;
    for (let k = 1; k < K; k++) {
      const x = P[k * 3],
        y = P[k * 3 + 1],
        z = P[k * 3 + 2];
      if (grid.cross(x, y, z, x + n[0] * near, y + n[1] * near, z + n[2] * near) < 0) continue;
      out[b] = Math.max(out[b], cut((k - 1) / (K - 1)));
      return;
    }
  }
  /** 눕힌 모양을 화면에 그릴 자료에 적는다. 다른 털에 가려져 있던 털끝이 옷 위로 나왔으므로 그늘도 걷는다 */
  function write(i, p, len) {
    const at = (k, a) => clamp(Math.round(((P[k * 3 + a] - p[a]) / len + 1) * 255), 0, 511);
    for (let k = 0; k < K; k++) {
      const light = Math.max(fur.pts[i * K + k] >>> 27, Math.round((LIT * k) / (K - 1)));
      laid[i * K + k] = (at(k, 0) | (at(k, 1) << 9) | (at(k, 2) << 18) | (light << 27)) >>> 0;
    }
  }
  /** 털끝 위에도 옷이 있는지. 가장자리 밖으로 빠져나온 털은 아니다 */
  const roofed = (x, y, z, n, len) => {
    const far = (0.04 * body.scale) / len;
    return grid.cross(x, y, z, x + n[0] * far, y + n[1] * far, z + n[2] * far) >= 0;
  };
  for (let i = from; i < to; i++) {
    const b = i * 4;
    out[b] = out[b + 1] = out[b + 2] = out[b + 3] = 0;
    const w0 = wgt[b],
      w1 = wgt[b + 1],
      /** 뼈의 무게 가운데 한 무리의 몫(0~255) */
      weightOf = (group) => (group[bone[b]] ? w0 : 0) + (group[bone[b + 1]] ? w1 : 0) + (group[bone[b + 2]] ? 255 - w0 - w1 : 0);
    if (weightOf(tucked) > 100) {
      out[b] = out[b + 3] = 255;
      moves.out.fill(255, b, b + 4);
      continue;
    }
    const at = [
        (root[b] / 65535) * sx + lx,
        (root[b + 1] / 65535) * sy + ly,
        (root[b + 2] / 65535) * sz + lz,
      ],
      p = body.at(at),
      len = (root[b + 3] / 65535) * reach * body.scale * look.long;
    const around = len + (body.pushHair ? REACH * body.scale : 0);
    if (
      p[0] < lo[0] - around ||
      p[0] > hi[0] + around ||
      p[1] < lo[1] - around ||
      p[1] > hi[1] + around ||
      p[2] < lo[2] - around ||
      p[2] > hi[2] + around
    )
      continue;
    const nl = length3(nor[b], nor[b + 1], nor[b + 2]) || 1;
    for (let k = 0; k < 3; k++) N[k] = (nor[b + k] / nl) * len;
    for (let k = 0; k < K; k++) {
      const v = pts[i * K + k];
      P[k * 3] = ((v & 511) / 255 - 1) * len;
      P[k * 3 + 1] = (((v >> 9) & 511) / 255 - 1) * len;
      P[k * 3 + 2] = (((v >> 18) & 511) / 255 - 1) * len;
    }
    if (look.curl < 1) straighten(P, K, at, N, len, look.curl);
    if (body.pushHair) {
      const n = N.map((v) => v / len);
      press[i] = body.pushHair(p, P, n, bone, wgt, b);
    }
    const skin = weightOf(apart) > 127 ? null : cover.at(p[0], p[1], p[2]),
      covered = skin !== null && skin.covered > 0.5,
      loose = weightOf(free) > 127 && !covered,
      rim = loose ? undefined : skin.rim; // skin은 cover.at을 다시 부르면 바뀐다
    const hidden = covered && (skin.gap < 0 || deep(skin.rim, skin.gap));
    if (hood && weightOf(chin) > 76 && ((covered && skin.rim > HOODED * body.scale) || hood.within(p))) {
      out[b] = out[b + 3] = 255;
      moves.out.fill(255, b, b + 4);
      continue;
    }
    const tucks =
      covered && weightOf(trunk) > 127 && skin.gap > 0 && skin.rim < Math.min(TUCK * body.scale, len * 0.7);
    if (tucks && tuck(i, p, len)) {
      moves.out.fill(0, b, b + 4);
      continue;
    }
    if (hidden) {
      out[b] = out[b + 3] = 255;
      if (rim > NEAR * body.scale) {
        moves.out.fill(255, b, b + 4);
        continue;
      }
    }
    for (let k = 0; k < K; k++) for (let a = 0; a < 3; a++) P[k * 3 + a] += p[a];
    // 옷 밖의 꼬리털은 흔들릴 때마다 셰이더가 등 위로 밀어낸다(back.js)
    if (!covered && weightOf(tail) > 76 && meet() <= 0) {
      moves.out.fill(0, b, b + 4);
      continue;
    }
    let side = hidden ? 0 : meet();
    const near = weightOf(chin) > 127,
      rests = near && (!loose || side < 0 || above(K - 1)), // 옷 위에 걸쳐 있을 수 있는 머리나 목의 털
      shaped = rests && loose && fringe.tidy(P, K);
    if (shaped) side = meet();
    const most = hidden ? 0 : stand(i, p, len, side, { rim, covered, loose, near, rests, arm: weightOf(limb) > 127, scalp: loose && weightOf(crown) > 127, height: at[1] });
    // 헐렁한 옷 밑에서 보이던 털은 가장자리에서 멀어도 본다
    moves.mark(b, P, N, len, out[b], moves.out, covered && !hidden ? 0 : rim);
    // 걸을 때는 고개를 거의 안 숙이므로, 서 있을 때 옷에 가려진 목털이 걸음마다 옷깃 밖으로 나오지 않게 한다
    for (let k = 0; k < 4; k++) moves.out[b + k] = Math.max(moves.out[b + k], (k && near) || body.slim ? out[b] : most);
    // 부푼 살을 따라 굽히거나 가닥으로 모은 모양. 서 있을 때 가려진 털도 움직이면 보일 수 있다
    if ((press[i] || shaped) && !out[b + 1] && Math.min(out[b], ...moves.out.subarray(b, b + 4)) < 255) {
      write(i, p, len);
      out[b + 1] = 255;
    }
  }
  /**
   * 턱과 목이 만나는 곳의 털은 가슴털 위에 묻혀 있다가, 옷이 가슴을 덮으면 수염 밑으로 성기게 삐져나온다.
   * 옷 위에 걸친 뒤로는 수염과 귀털이 끝나는 높이까지만 남긴다. 잘리는 정도(0~255)
   */
  function beyond(i, len) {
    const e = (K - 1) * 3,
      end = fringe.end(body.polar(P[e], P[e + 1], P[e + 2])[1], i);
    if (P[e + 1] > end) return 0;
    let on = 1, // 옷 위로 나온 첫 점
      low = 1; // 끝나는 높이를 지나는 자리
    while (on < K - 1 && !above(on)) on++;
    while (low < K - 1 && P[low * 3 + 1] > end) low++;
    const [y, z] = [P[low * 3 - 2], P[low * 3 + 1]],
      last = Math.max(
        on - 1 + (mix(...PAST, ((i * 5153) % 89) / 89) * body.scale * (K - 1)) / len,
        low - clamp((end - z) / Math.max(1e-9, y - z), 0, 1),
      );
    return last < K - 1 ? cut(last / (K - 1)) : 0;
  }
  /** 끈 위로 높이 지나가는 털은 끈의 가장자리에서 멈춘다. 끈은 옷과 달리 둘레의 털에 다 가릴 만큼 가늘다. 잘리는 정도(0~255) */
  function part(i, len) {
    for (let k = 1; k < K; k++)
      if (above(k)) return cut(Math.max(0, k - 1) / (K - 1) + (over(((i * 7919) % 97) / 97) * body.scale) / len);
    return 0;
  }
  /** 털의 k번째 점 바로 안쪽이 옷인지 */
  function above(k) {
    const x = P[k * 3],
      y = P[k * 3 + 1],
      z = P[k * 3 + 2],
      [s, c, r] = body.polar(x, y, z);
    body.place(s, c, Math.max(0, r - HANG * body.scale), inner);
    return grid.cross(x, y, z, inner[0], inner[1], inner[2]) >= 0;
  }
  /** 털끝 바로 밑의 살이 옷에 덮였고 가장자리에서 먼지. 그런 털은 눕혀도 털끝이 옷 밖으로 못 나온다 */
  function buried() {
    const e = (K - 1) * 3,
      [s, c] = body.polar(P[e], P[e + 1], P[e + 2]);
    body.place(s, c, body.read(body.R, s, c), inner);
    const skin = cover.at(inner[0], inner[1], inner[2]);
    return skin !== null && skin.covered > 0.9 && skin.rim > MARGIN * body.scale;
  }
  /** 옷을 만난 자리부터 털끝까지가 옷의 열린 가장자리에 닿을 만큼 긴지 */
  function reaches() {
    const from = Math.ceil(where),
      need = grid.hit.rim - SLACK;
    let long = 0;
    for (let k = Math.max(1, from); k < K && long < need; k++)
      long += length3(P[k * 3] - P[k * 3 - 3], P[k * 3 + 1] - P[k * 3 - 2], P[k * 3 + 2] - P[k * 3 - 1]);
    return long >= need;
  }
  /**
   * 밑단 바로 안쪽에서 자란 긴 털을 옷 밑으로 눕혀 밑단 밖으로 빼낸다. 자르기만 하면 밑단 옆에 맨살이 띠처럼 드러난다.
   * P는 뿌리에서 잰 자리로 받는다. 밖으로 못 나오면 P를 그대로 두고 false
   */
  function tuck(i, p, len) {
    const b = i * 4;
    was.set(P);
    for (let k = 0; k < K; k++) for (let a = 0; a < 3; a++) P[k * 3 + a] += p[a];
    if (meet() > 0 && reaches() && !buried() && drape(P, K, grid, ((i * 7919) % 97) / 97) === K - 1) {
      let k = K - 1;
      while (k > 0 && !roofed(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], N, len)) k--;
      if (k < K - 2 && !above(K - 1)) {
        write(i, p, len);
        out[b + 1] = 255;
        out[b + 3] = Math.round(mix(ROOTS[0], ROOTS[1], Math.max(0, k / (K - 1) - FADE)));
        return true;
      }
    }
    P.set(was);
    return false;
  }
  /** 서 있을 때 옷에 닿는 털을 자르거나 눕힌다. side = meet의 결과, rim = 뿌리에서 옷의 가장자리까지의 거리(머리털은 없다), near = 머리나 목의 털인지, rests = 그 가운데 옷 위에 걸쳐 있을 수 있는지, height = 원래 모형에서 뿌리의 높이. 돌려주는 값 = 움직일 때도 적어도 이만큼은 자른다(0~255) */
  function stand(i, p, len, side, { rim, covered, loose, near, rests, arm, scalp, height }) {
    const b = i * 4;
    if (covered) {
      // 옷 밑에서 자란 털: 옷에 닿기 조금 전에 자른다
      if (side) out[b] = cut(where / (K - 1) - 0.003 / len);
      if (side || roofed(...P.subarray(-3), N, len)) {
        out[b + 3] = 255;
        skim(b, N, len);
      } else if (above(K - 1))
        out[b] = out[b + 3] = 255; // 모자와 몸판 사이로 빠져나와 옷 위에 놓인 털
      else {
        // 가장자리 밖으로 빠져나온 털은 옷 밑에 있는 뿌리 쪽만 적어 둔다
        let k = K - 2;
        while (k > 0 && !roofed(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], N, len)) k--;
        out[b + 3] = Math.round(mix(ROOTS[0], ROOTS[1], k / (K - 1)));
      }
      trim(b);
      return 0;
    }
    // 옷 밖에서 자란 털: 옷 속으로 들어가면 옷 위에 눕힌다. 못 눕힌 곳부터는 자른다
    if (side < 0) {
      const pick = ((i * 7919) % 97) / 97, // 털마다 조금씩 다른 값(0~1)
        // 머리와 꼬리의 긴 털은 끝까지 눕히고, 몸의 털은 가장자리만 살짝 덮는다. 길게 덮으면 고개를 숙일 때 옷 위로 선다
        past = scalp
          ? 0 // 얼굴 둘레의 털은 쓴 모자 위로 넘어오지 않는다
          : loose
          ? K
          : ((over(pick) * body.scale * (K - 1)) / len) * smooth(...SHORT, len / body.scale),
        last = Math.min(where + past, drape(P, K, grid, pick));
      write(i, p, len);
      out[b + 1] = 255;
      if (last < K - 1) out[b] = cut(last / (K - 1));
    } else if (side || (near && roofed(...p, N, len) && roofed(...P.subarray(-3), N, len))) {
      // 옷깃 밑의 턱털
      if (side) out[b] = cut(where / (K - 1) - 0.003 / len);
      skim(b, N, len);
    } else if (body.slim && !loose && rim < len && !arm) out[b] = part(i, len);
    const most = Math.max(rests && above(K - 1) ? beyond(i, len) : 0, scalp ? hood.over(P, K, height, len, ((i * 7919) % 97) / 97) : 0);
    out[b] = Math.max(out[b], most);
    trim(b);
    if (!loose) out[b + 2] = Math.round(255 * (1 - smooth(0, 0.022, rim)));
    // 움직이면 뿌리가 옷 밑으로 들어갈 수 있다. 짧은 털은 살에 붙어 누워 있어, 뿌리를 뒤로 물리면 통째로 살에 가려진다
    if (rim < 0.022 && len > SHORT[0] * body.scale) out[b + 3] = Math.round(mix(ROOTS[0], ROOTS[1], BESIDE));
    return most;
  }
}
