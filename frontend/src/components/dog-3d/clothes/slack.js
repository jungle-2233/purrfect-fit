// 옷이 몸보다 얼마나 남는지 자리마다 재서, 움직일 때 천이 얼마나 출렁일 수 있는지를 정한다. 실제로 흔드는 일은 swing.js가 한다.
import * as THREE from "three";
import { clamp, mix, smooth } from "./grid.js";
import { makeNearSkin, skinNormals } from "./near-skin.js";
import { nearest } from "./nearest.js";
import { follow, makeNet, samePlaces } from "./net.js";

const STEP = 6; // 옷감의 줄과 칸을 이만큼씩 건너뛴 점(매듭)만 흔든다
const MOST_KNOTS = 2000; // 매듭의 번호를 그림에 적을 수 있는 한계
const SQUASH = 0.45; // 옷 밑에서 털이 눌리고 남는 높이. 서 있던 높이의 몇 배
const SNUG = 0.004; // 이만큼(m) 뜬 것은 남는 천으로 보지 않는다. 맞는 옷도 오목한 곳에서는 조금 뜬다
const MOST = 0.045; // 살에서 이보다 멀리 떨어진 천은 더 재지 않는다(m)
const MOST_GO = 0.026; // 아무리 커도 이보다(m) 많이 벗어나지는 않는다
const SPREADS = [3, 120]; // 남는 천을 둘레로 고르게 하는 횟수. 앞은 그 자리, 뒤는 옷 전체가 헐렁한 정도
const FITS = { neckCm: 5, chestCm: 7.5, backCm: 5 }; // 옷이 강아지보다 이만큼(cm)까지 커도 맞는 옷이다. 사이즈 판정의 "맞음"(backend/app/size_verdicts/service.py)과 같다
const EASE = 0.018; // 큰 옷에서 가슴둘레의 이만큼(m)은 남는 천으로 세지 않는다
const FOLD = [0.034, 0.06]; // 흔들릴 때 잡히는 주름 사이의 간격(m). 얇은 천, 두꺼운 천
const STIFF = 0.3; // 패딩처럼 두꺼운 천은 얇은 천의 이만큼만 출렁인다
const NECK = [0.006, 0.075]; // 목솔기에서 이만큼(m)까지는 거의 안 흔들린다
const ARM = [0.03, 0.35]; // 앞다리 구멍에서 이만큼(m)까지는 소매나 다리에 걸려 덜 흔들린다. 구멍에서 흔들리는 몫
const SLEEVE = 0.6; // 소매와 바지는 다리에 걸려 몸판의 이만큼만 출렁인다. 더 출렁이면 걸을 때 솔기 뒤가 벌어진다
export const TIES = 2; // 점 하나가 그림에서 쓰는 칸: 따라가는 매듭 넷의 번호, 저마다의 몫
export const WIDTH = 1024;

/**
 * @param sewn pack.js가 묶은 옷, parts = 그 조각들, item 상품 자료, size 사이즈표 한 줄
 * @returns null이면 강아지에게 맞거나 흔들릴 만큼 남지 않는 옷이다. 아니면 매듭마다
 *   { pos 자리, nor 겉을 보는 방향, bone, wgt 따라가는 뼈, room [몸 쪽, 바깥, 옆으로 갈 수 있는 거리(m)], loose 헐렁한 정도 0~1, fold 주름 사이의 간격(m),
 *     beside 둘레의 매듭 넷(없으면 자기 번호), same 같은 자리에 겹친 매듭의 묶음(묶음마다 개수를 앞에 적는다), seams 몸판을 따라가는 소매의 매듭 { knot, near, part },
 *     ties 옷의 점마다 따라가는 매듭(그림 자료), count 옷의 점 수 }
 */
export function makeSlack(body, sewn, parts, item, size) {
  if (item.templateType === "harness") return null; // 하네스는 줄을 조여 몸에 붙인다
  if (isFitting(body.fit.want, size)) return null;
  let first = 0;
  const nets = [];
  for (const p of parts) {
    if (p.net) nets.push({ first, cols: p.cols, rows: p.rows, seam: p.seam ?? 0, limb: p.limb });
    first += p.pos.length / 3;
  }
  if (!nets.length) return null;
  let net = makeNet(sewn, nets, STEP);
  for (let step = STEP + 1; net.ids.length > MOST_KNOTS; step++) net = makeNet(sewn, nets, step);
  const n = net.ids.length,
    S = body.scale,
    thick = (item.material.thicknessMm ?? 2) / 1000,
    soft = mix(1, STIFF, smooth(0.003, 0.009, thick)),
    big = size.chestCm ? Math.max(0, size.chestCm / 100 - body.fit.measured.chestCm / 100 - EASE) / (2 * Math.PI) : 0,
    { beside, limb } = neighbors(net),
    spare = spareAt(body, net, limb, thick),
    near = spread(spare, beside, SPREADS[0]),
    wide = spread(near, beside, SPREADS[1]),
    s = Float32Array.from({ length: n }, (_, k) => body.polar(...net.pos.subarray(k * 3, k * 3 + 3))[0]),
    neck = s.reduce((most, v, k) => (limb[k] ? most : Math.max(most, v)), -1e9),
    room = new Float32Array(n * 3),
    loose = new Float32Array(n);
  let top = 0;
  for (let k = 0; k < n; k++) {
    const arm = mix(ARM[1], 1, smooth(0, ARM[0] * S, sewn.edge[net.ids[k] * 2 + 1])),
      own = limb[k] ? SLEEVE : smooth(NECK[0] * S, NECK[1] * S, neck - s[k]) * arm,
      [here, all] = [near[k] * own * soft, (limb[k] ? wide[k] : Math.max(wide[k], big)) * own * soft];
    room.set([Math.min(spare[k], near[k]) * own * soft * 0.8, Math.min(here * 0.6 + all * 1.5, MOST_GO * S), Math.min(here * 0.6 + all * 2.2, MOST_GO * S)], k * 3);
    loose[k] = clamp((here + all) / (0.015 * S), 0, 1);
    top = Math.max(top, room[k * 3 + 1]);
  }
  if (top < 0.002 * S) return null;
  const pick = (from, size) => {
      const to = new from.constructor(n * size);
      net.ids.forEach((v, k) => to.set(from.subarray(v * size, (v + 1) * size), k * size));
      return to;
    },
    { part, near: held, sewnTo } = follow(sewn, net, parts),
    welds = samePlaces(sewn.pos, nets);
  // 조각이 나뉘는 곳의 겹친 점들은 똑같이 움직여야 금이 가지 않는다
  for (const [one, ...others] of welds)
    for (const v of others) {
      held.copyWithin(v * 4, one * 4, one * 4 + 4);
      part.copyWithin(v * 4, one * 4, one * 4 + 4);
    }
  const knotOf = new Map(Array.from(net.ids, (v, k) => [v, k])),
    same = welds.map((list) => list.map((v) => knotOf.get(v)).filter((k) => k !== undefined)).filter((list) => list.length > 1),
    seams = sewnTo.filter(({ v, share }) => share > 0.5 && knotOf.has(v)).map(({ v, near: to }) => ({ knot: knotOf.get(v), near: to.map(([k]) => k), part: to.map(([, w]) => w) }));
  return {
    pos: net.pos,
    nor: pick(sewn.nor, 3),
    bone: pick(sewn.bone, 4),
    wgt: pick(sewn.wgt, 3),
    room,
    loose,
    fold: mix(...FOLD, 1 - (soft - STIFF) / (1 - STIFF)) * S,
    beside,
    same: Uint16Array.from(same.flatMap((list) => [list.length, ...list])),
    seams,
    ties: toTies(held, part),
    count: held.length / 4,
  };
}

/** "잘 맞아요"라고 하는 옷은 천이 조금 남아도 몸을 그대로 따라간다. 따로 출렁이면 큰 옷처럼 보인다. 조절되는 옷은 몸에 맞게 조인 것으로 본다 */
const isFitting = (dog, size) =>
  Object.entries(FITS).every(([part, most]) => size[part] && (size[part.replace("Cm", "MinCm")] ?? size[part]) - dog[part] <= most + 0.01);

/** 매듭마다 둘레의 매듭 넷 [왼쪽, 오른쪽, 위, 아래]과, 소매나 바지의 매듭인지 */
function neighbors({ grids, ids }) {
  const beside = new Uint16Array(ids.length * 4),
    limb = new Uint8Array(ids.length);
  for (const { start, is, js, limb: side } of grids)
    for (let i = 0; i < is.length; i++)
      for (let j = 0; j < js.length; j++) {
        const k = start + i * js.length + j;
        beside.set([j ? k - 1 : k, j < js.length - 1 ? k + 1 : k, i ? k - js.length : k, i < is.length - 1 ? k + js.length : k], k * 4);
        limb[k] = side ? 1 : 0;
      }
  return { beside, limb };
}

/** 매듭마다 옷에 눌린 털에서 더 떠 있는 거리(m) */
function spareAt(body, net, limb, thick) {
  const { skin } = body.dog,
    list = Array.from({ length: body.pos.length / 3 }, (_, v) => v),
    find = nearest(body.pos, list),
    touch = makeNearSkin(body.pos, skinNormals(skin), list);
  return Float32Array.from(net.ids, (_, k) => {
    const p = net.pos.subarray(k * 3, k * 3 + 3),
      [[far, v]] = find(p, 1),
      up = touch.lift(v, ...p),
      off = Math.min(up < 0 ? 0 : Math.sqrt(far), MOST * body.scale),
      [s, c] = body.polar(...p),
      fur = limb[k] ? body.legs[0].loft * SQUASH : body.lay(s, c, SQUASH);
    return net.open[k] ? 0 : Math.max(0, off - fur - thick - SNUG * body.scale);
  });
}

/** 둘레의 매듭과 고르게 한다 */
function spread(values, beside, times) {
  let now = values;
  for (let t = 0; t < times; t++)
    now = now.map((v, k) => {
      let sum = 0;
      for (let q = 0; q < 4; q++) sum += now[beside[k * 4 + q]] / 4;
      return mix(v, sum, 0.7);
    });
  return now;
}

function toTies(near, part) {
  const total = near.length / 4,
    half = THREE.DataUtils.toHalfFloat,
    data = new Uint16Array(WIDTH * Math.ceil((total * TIES) / WIDTH) * 4);
  for (let v = 0; v < total; v++)
    for (let q = 0; q < 4; q++) {
      data[v * TIES * 4 + q] = half(near[v * 4 + q]);
      data[(v * TIES + 1) * 4 + q] = half(part[v * 4 + q]);
    }
  return data;
}
