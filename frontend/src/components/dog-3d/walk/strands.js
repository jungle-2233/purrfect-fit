// 여러 마리를 그릴 때 강아지마다 털을 몇 올 그릴지 정한다. 멀어도 그림으로 바꾸지 않고 털 수만 줄인다.
// 화면 속 길이(px)마다 42만 올과 견줘서, 한 걸음 움직일 때 저절로 달라지는 정도보다 차이가 작은 수를 골랐다.
import { LEVELS, mostStrands } from "../animated/dog.js";

const FULL = LEVELS.at(-1).strands;
const ENOUGH = { px: 130, strands: 70000, grow: 1.15 }; // 130px에서 7만 올, 240px에서 14만 올, 340px에서 21만 올
const FRIEND = 0.6; // 느린 기기에서는 내 강아지보다 친구들의 털부터 줄인다
const LEAST = 24000;
const STEP = 1.12; // 털 수가 이만큼(배) 넘게 달라져야 바꾼다. 움직일 때마다 조금씩 바꾸지 않는다
const WIDEST = 2.4; // 털이 모자랄 때 올을 굵게 그리는 한계(배)

/** 화면에서 px만큼 길게 보이는 강아지는 이만큼 그리면 더 그려도 티가 안 난다 */
export const enough = (px) => Math.min(FULL, Math.max(ENOUGH.strands, ENOUGH.strands * (px / ENOUGH.px) ** ENOUGH.grow));

/** 털을 그리는 단계(LEVELS)에서 강아지가 그릴 털 수. isSmall = 작게 보여서 한 올의 점을 줄이고 털을 더 그리는지(dog.js의 setSmall) */
export function strandsFor(px, level, isMine, isSmall = false) {
  const strands = mostStrands(level, isSmall), most = isMine || strands === FULL ? strands : Math.max(LEAST, strands * FRIEND);
  return Math.min(enough(px), most);
}

/** 털이 모자란 만큼 올을 굵게 그려 빈틈을 막는 배율 */
export const widthFor = (px, strands) => Math.min(WIDEST, Math.max(1, (enough(px) / strands) ** 0.85));

/** dog.setMost를 조금씩 바뀔 때마다 부르지 않게 한다 */
export function createLimit(dog) {
  let last = 0;
  return (strands) => {
    if (last && strands < last * STEP && strands > last / STEP) return;
    last = strands;
    dog.setMost(Math.round(strands));
  };
}
