import type { CUTS } from "@/components/dog-3d/groom/cuts";

export type CutId = keyof typeof CUTS;
/** 3D 강아지에서 읽은 털. components/dog-3d/groom/describe.js */
export type Coat = { kind: string; curl: number; mm: number };

const CURLY = 0.1; // 몸털이 이보다 굽어 있으면 곱슬. 푸들은 0.3이 넘고 말티즈는 0.03쯤이다
const STAND = 0.007; // 이보다 곧으면 겉으로 뻗는 이중모. 흘러내리는 긴 털은 0.01이 넘는다
const SHORT = 14; // 몸털이 이보다 짧으면(mm) 가위로 모양을 낼 털이 없다. 퍼그, 비글은 12mm를 넘지 않는다

// 견종마다 하는 컷. 미용 글에 이름, 모양, 사진이 함께 나오는 것만 적는다.
// 푸들 busan.com code=2022030218275156993, 콘티넨탈 code=20220413000041
// 비숑 busan.com code=2021101318162196462
// 말티즈 busan.com code=20210728000002, 무스타슈·곰돌이 mypetlife.co.kr/130923
// 시추 busan.com code=20210825000032
// 포메라니안 busan.com code=20220202000008, mypetlife.co.kr/138922
// 슈나우저 busan.com code=20211124000011
// 요크셔테리어와 말티푸는 컷 이름을 따로 적은 글이 없어, 털이 같은 말티즈와 푸들의 컷을 쓴다.
const BY_BREED = {
  poodle: ["teddy", "bichon", "earPop", "broccoli", "candy", "sporting", "continental"],
  bichon: ["helmet", "earPop", "teddy"],
  curlyMix: ["teddy", "earPop", "helmet", "sporting"],
  maltese: ["almeori", "baby", "teddy", "mustache", "sporting"],
  silkyMix: ["almeori", "baby", "teddy", "sporting"],
  shihTzu: ["almeori", "sporting"],
  yorkshire: ["almeori", "sporting"],
  pomeranian: ["teddy", "seal"],
  schnauzer: ["showline", "ridge"],
} satisfies Record<string, CutId[]>;
type Group = keyof typeof BY_BREED;

/** 3D 강아지의 영어 견종 이름으로 찾는다. 위에서부터 먼저 맞는 것을 쓴다 */
const NAMES: [RegExp, Group | "maltipoo"][] = [
  [/maltipoo|cockapoo|doodle|poodle mix/, "maltipoo"],
  [/poodle/, "poodle"],
  [/bichon/, "bichon"],
  [/maltese/, "maltese"],
  [/shih tzu|shih-tzu|lhasa/, "shihTzu"],
  [/yorkshire|silky terrier/, "yorkshire"],
  [/pomeranian/, "pomeranian"],
  [/schnauzer/, "schnauzer"],
];
/** 프로필에 적힌 견종(entities/pet/breeds.ts의 이름). 여기 없는 견종은 맞는 컷이 없다. 믹스와 기타는 3D 강아지의 털로 고른다 */
const KNOWN: Record<string, Group | "maltipoo"> = {
  말티푸: "maltipoo", 푸들: "poodle", 비숑: "bichon", 말티즈: "maltese", 시추: "shihTzu", 요크셔테리어: "yorkshire", 포메라니안: "pomeranian",
};
// 속털이 빽빽한 이중모. 짧게 밀면 털이 고르게 다시 안 자랄 수 있다: open.lib.umn.edu/animaldermatology2 (Canine Post-Clipping Alopecia)
const DOUBLE = /pomeranian|spitz|eskimo|malinois|keeshond|corgi|shiba|jindo|dingo|rural dog|husky|malamute|samoyed|collie|shepherd|sheepdog|chow|newfoundland|leonberger|bernard|bernese|pyrenees|tibetan mastiff|retriever|akita/;
const KNOWN_DOUBLE = ["포메라니안", "시바견", "진돗개", "웰시코기", "골든 리트리버"];

/** 이 강아지에게 맞는 컷과, 화면에 보여 줄 까닭. 정해진 표로만 고른다. breed는 프로필에 적힌 견종의 이름 */
export function cutsFor({ kind, curl, mm }: Coat, breed: string | null): { ids: CutId[]; note: string } {
  const isKnown = breed !== null && breed !== "믹스" && breed !== "기타";
  const isDouble = isKnown ? KNOWN_DOUBLE.includes(breed) : DOUBLE.test(kind) || curl < STAND;
  const named = isKnown ? KNOWN[breed] : NAMES.find(([name]) => name.test(kind))?.[1];
  const group = named === "maltipoo" ? (curl > CURLY ? "curlyMix" : "silkyMix") : named ?? (!isKnown && !isDouble && mm >= SHORT && curl > CURLY ? "curlyMix" : undefined);
  if (group) return { ids: BY_BREED[group], note: isDouble ? "속털이 빽빽한 아이라, 바짝 밀지 않고 가위로 다듬는 컷만 모았어요." : "견종과 털에 맞는 컷만 모았어요." };
  if (mm < SHORT) return { ids: [], note: "털이 짧은 아이라 컷이 따로 없어요. 빗질과 목욕만으로 충분해요." };
  return {
    ids: [],
    note: isDouble
      ? "속털이 빽빽한 아이라 짧게 밀면 털이 고르게 다시 안 자랄 수 있어요. 빗질하고 발바닥 털만 다듬어 주세요."
      : "이 견종이 하는 컷은 아직 준비하지 못했어요.",
  };
}
