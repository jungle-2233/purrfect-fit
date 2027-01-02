// 몸통을 감싸는 옷의 밑단 자리. 등은 사이즈표의 길이만큼, 옆은 사진의 밑단 모양대로, 배는 앞다리를 지나 배 가운데까지 내려온다.
import { clamp, COLS, lerpList, mix, smooth } from "./grid.js";

const BELLY = 0.56; // 배판이 끝나는 자리. 등 길이의 몇 배
const BELLY_MOST = 0.64; // 더 길면 뒷다리에 걸린다
const BIG = 0.08; // 가슴둘레가 이만큼(m) 남으면 등 쪽 밑단이 꼬리 양옆으로 엉덩이까지 다 내려온다
const SHORT = 0.36; // 치마가 달린 큰 옷도 꼬리 앞에 등의 이 몫만큼은 치마가 얹힐 자리를 남긴다
const THIGH = 1.1; // 배 쪽 몸이 이만큼 굵어지면 뒷다리가 시작된 것으로 본다

/**
 * 옷은 등의 같은 자리에서 몸을 가로질러 자른 단면을 따라 놓인다.
 * 등 길이가 강아지보다 긴 옷은 꼬리 앞에서 멈추고, 남는 길이는 주름이 된다.
 * @param cloth share(칸) = 등 가운데 0 ~ 배 가운데 1, backPath = 등을 따라 걷는 길(walk.js), over = 가슴에서 남는 둘레(m)
 * @returns hems: 칸마다 밑단이 놓이는 몸의 자리, freeHems: 뒷다리에 걸리지 않을 때의 자리, hemLen(a): 옷감의 길이
 */
export function hemsOf(body, { shape, size, share, lay, backPath, backLen, skirt, over, chestS, legZ }) {
  // 가슴 자리에서 옷이 남을수록 남는 등 길이가 꼬리 양옆으로 엉덩이까지 더 내려온다
  const S = body.scale,
    big = smooth(0, BIG * S, over),
    // 치마가 등에 얹힐 길이. 큰 옷은 몸판이 등을 먼저 덮고, 치마는 남는 자리에 얹혀 엉덩이 너머로 늘어진다.
    // 치마 길이를 다 남기면 몸판이 목 쪽으로 몰려, 남는 천이 앞다리 사이로 흘러내린다
    back = backPath.to(body.tail),
    onBack = Math.min(skirt, Math.max(back * SHORT, back - backLen)),
    sweep = skirt ? 0 : big, // 치마는 곧은 허리선에 달린다. 허리선이 꼬리 양옆으로 꺾여 내려가면 치마가 겹쳐 서로 뚫는다
    rump = (a) => mix(body.tail + 0.003 * S + onBack, body.tail * 0.35, sweep * smooth(0.14, 0.3, a)),
    backTo = (d, a = 0) => Math.max(backPath(d), rump(a)),
    side = lerpList(shape.hem, 1),
    /** 옆선에서 배 가운데로 가며 밑단이 올라가는 몫 0 ~ 1. 배 쪽 사진에서 읽은 곡선(shape.rise)이 있으면 그대로 따른다 */
    rise = (a) => (shape.rise ? lerpList(shape.rise, clamp(a * 2 - 1, 0, 1)) : smooth(0.5, 0.95, a)),
    bellyPart = Math.min(size.bellyCm ? size.bellyCm / size.backCm : BELLY, BELLY_MOST),
    legBack = legZ - body.legs[0].half - 0.032 * S;
  let bellyS = backTo(backLen * bellyPart);
  while (bellyS > 0.01 && body.place(bellyS, 0, 0)[2] > legBack) bellyS -= 0.002;
  // 배 쪽 밑단은 뒷다리가 시작되는 자리를 넘지 않는다. 넘으면 허벅지를 덮어 자루처럼 튀어나온다
  const thighAt = (c) => {
    const wide = (s) => body.read(body.R, s, c) + lay(s, c);
    let waist = chestS; // 허리에서 가장 잘록한 자리
    for (let s = chestS; s > 0.06 * S; s -= 0.003) if (wide(s) < wide(waist)) waist = s;
    let s = waist;
    while (s > 0 && wide(s) < wide(waist) * THIGH) s -= 0.002;
    return s;
  };
  /** 등에서 잰 길이로 본 칸마다의 밑단. 등은 사진의 밑단 모양대로, 배는 배판의 길이대로 */
  const hemLen = (a) =>
      backLen * (a < 0.5 ? lerpList(shape.hem, a * 2) : mix(side, bellyPart, rise(a))),
    freeHems = Float32Array.from({ length: COLS }, (_, c) => {
      const a = share(c);
      return a < 0.5 ? backTo(hemLen(a), a) : mix(backTo(backLen * side, a), bellyS, rise(a));
    }),
    // 큰 옷은 옆이 허벅지 바깥을 덮고, 배 쪽만 뒷다리 앞에서 멈춘다
    hems = freeHems.map((hem, c) => {
      const a = share(c),
        stop = mix(smooth(0.42, 0.56, a), smooth(0.62, 0.9, a), big);
      return mix(hem, Math.max(hem, thighAt(c)), stop);
    });
  return { side, rise, bellyPart, rump, hemLen, freeHems, hems };
}
