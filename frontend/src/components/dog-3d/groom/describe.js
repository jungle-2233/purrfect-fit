// 강아지 파일에서 견종과 털의 생김새를 읽는다. 어떤 컷이 맞는지는 화면(features/pet-agent/groom/cutsFor.ts)이 이 값으로 고른다.
import { partsOf } from "./body.js";
import { rank } from "./shapes.js";

const LOOKED = 30000, STEP = 5; // 털은 온몸에 고르게 섞여 있어 앞의 일부만 띄엄띄엄 본다

/**
 * @param hair { root, bone, pts } 자르지 않은 털
 * @returns kind = 강아지 파일에 적힌 이름과 사진에서 읽은 견종(영어), mm = 몸털의 보통 길이, curl = 몸털이 굽은 정도. 0이면 곧고, 푸들은 0.3이 넘는다
 */
export function describe({ K, bones, breed }, { root, bone, pts }, reach) {
  const parts = partsOf(bones), curls = [], longs = [];
  for (let i = 0; i < Math.min(root.length / 4, LOOKED); i += STEP) {
    const long = (root[i * 4 + 3] / 65535) * reach;
    if (parts[bone[i * 4]] !== 0 || long < 0.001) continue;
    let run = 0, was = [0, 0, 0];
    for (let k = 0; k < K; k++) {
      const v = pts[i * K + k], at = [v & 511, (v >>> 9) & 511, (v >>> 18) & 511].map((n) => (n / 255 - 1) * long);
      if (k) run += Math.hypot(at[0] - was[0], at[1] - was[1], at[2] - was[2]);
      was = at;
    }
    curls.push(1 - Math.hypot(...was) / (run || 1));
    longs.push(run * 1000);
  }
  return { kind: `${breed?.name ?? "maltipoo"} ${breed?.label ?? ""}`.toLowerCase(), curl: rank(curls, 0.5), mm: rank(longs, 0.5) };
}
