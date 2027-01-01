import type { CUTS } from "@/components/dog-3d/groom/cuts";

export type CutId = keyof typeof CUTS;
/** 3D 강아지에서 읽은 털. components/dog-3d/groom/describe.js */
export type Coat = { kind: string; curl: number; mm: number };

const CURLY = 0.1; // 몸털이 이보다 굽어 있으면 곱슬. 푸들은 0.3이 넘고 말티즈는 0.03쯤이다
const STAND = 0.007; // 이보다 곧으면 겉으로 뻗는 이중모. 흘러내리는 긴 털은 0.01이 넘는다
const SHORT = 14; // 몸털이 이보다 짧으면(mm) 가위로 모양을 낼 털이 없다. 퍼그, 비글은 12mm를 넘지 않는다

/** 털의 갈래. 사진과 프로필의 견종이 다른 강아지인지 가릴 때 쓴다 */
type Fur = "curly" | "silky" | "wire" | "double" | "long" | "smooth";
type Row = { fur: Fur; cuts: CutId[] };

// 견종마다 실제로 하는 미용. 이름과 모양을 사진과 함께 확인한 것만 적는다.
// 부산일보(busan.com/view/busan/view.php?code=): 푸들 2022030218275156993, 콘티넨탈 20220413000041, 비숑 2021101318162196462, 말티즈 20210728000002,
//   시추 20210825000032, 포메라니안 20220202000008, 슈나우저 20211124000011
// 비마이펫(mypetlife.co.kr/): 푸들 램·모히칸 143110, 말티즈 무스타슈·부츠컷·판타롱·클리핑 130923, 포메라니안 라이언·포메컷 138922
// 미용실 사진(alltahtdog.com/cases/): 민들레컷 ig-20240308-0158, 비숑 스포팅 하이바 ig-20240313-0058, 온몸을 짧게 민 미용 ig-20250921-0322, 시바견 위생 목욕 ig-20260317-0031. 미용의 종류 alltahtdog.com/styles
// 한국애견연맹 견종 표준의 그림(thekkf.or.kr/m/03_kkf_service/03_approval_3.php?gid=G&idx=): 에어데일 40, 베들링턴 41, 케언 43, 휘튼 46, 케리블루 48, 레이크랜드 49,
//   노퍽 52, 노리치 53, 실리엄 56, 스코티시 58, 폭스테리어 59, 웨스티 61, 코커 98·99, 포르투기즈 워터독 104, 그리펀 108
// 미용사가 쓴 미용법: 아이리시 세터 animalbehaviorcollege.com/blog/animal-career-advice/grooming/irish-setter-grooming, 스프링어 스패니얼 groomertogroomer.com/?p=32559,
//   뉴펀들랜드 igroomhub-squarespace.squarespace.com/group-6-utility-advanced/newfoundland. 자르지 않는 견종 카발리에 akc.org/expert-advice/health/how-to-groom-a-cavalier-king-charles-spaniel
// 나머지는 미용사가 올린 사진의 제목으로 확인했다: 말티푸의 알머리컷·베이비컷·곰돌이컷·스포팅·전체 가위컷·짧게 민 미용, 요크셔테리어와 시추의 곰돌이컷·판타롱·썸머컷, 페키니즈의 곰돌이컷·가위컷,
//   셔틀랜드 쉽독과 차우차우의 라이언컷, 웰시코기의 엉뽕컷·라인 정리, 사모예드와 스피츠의 전체 가위컷, 장모 치와와의 가위컷·물개컷, 골든 리트리버의 라인 정리, 올드 잉글리시 쉽독의 가위컷
const MIXED: CutId[] = ["teddy", "almeori", "baby", "scissor", "sporting", "summer"];
const BREEDS = {
  poodle: { fur: "curly", cuts: ["teddy", "bichon", "earPop", "broccoli", "candy", "lamb", "mohican", "pantalon", "sporting", "continental"] },
  bichon: { fur: "curly", cuts: ["helmet", "dandelion", "earPop", "teddy", "helmetSporting", "scissor"] },
  curlyMix: { fur: "curly", cuts: MIXED },
  bedlington: { fur: "curly", cuts: ["bedlington", "sporting", "hygiene"] },
  waterDog: { fur: "curly", cuts: ["waterLion", "sporting", "hygiene"] },
  maltese: { fur: "silky", cuts: ["almeori", "baby", "teddy", "mustache", "pantalon", "boots", "sporting", "summer"] },
  silkyMix: { fur: "silky", cuts: MIXED },
  shihTzu: { fur: "silky", cuts: ["teddy", "almeori", "pantalon", "sporting", "summer"] },
  yorkshire: { fur: "silky", cuts: ["teddy", "pantalon", "skirt", "sporting", "summer"] },
  pekingese: { fur: "silky", cuts: ["teddy", "scissor", "hygiene"] },
  schnauzer: { fur: "wire", cuts: ["showline", "ridge", "beardSummer"] },
  westie: { fur: "wire", cuts: ["cottage", "cottageSkirt", "hygiene"] },
  scottie: { fur: "wire", cuts: ["scottie", "hygiene"] },
  terrier: { fur: "wire", cuts: ["terrier", "cottage", "hygiene"] },
  softTerrier: { fur: "curly", cuts: ["terrier", "hygiene"] },
  whiskers: { fur: "wire", cuts: ["whiskers", "hygiene"] },
  /** 하는 미용의 사진을 찾지 못한 철사 털 */
  wire: { fur: "wire", cuts: ["hygiene"] },
  sheepdog: { fur: "wire", cuts: ["scissor", "summer", "hygiene"] },
  pomeranian: { fur: "double", cuts: ["teddy", "pomRound", "fox", "seal", "lion"] },
  spitz: { fur: "double", cuts: ["scissor", "teddy", "airy", "hygiene"] },
  chow: { fur: "double", cuts: ["teddy", "lion", "airy", "hygiene"] },
  sheltie: { fur: "double", cuts: ["lion", "airy", "hygiene"] },
  corgi: { fur: "double", cuts: ["buns", "feathers", "airy", "hygiene"] },
  /** 속털을 빼고 발만 다듬는 견종 */
  double: { fur: "double", cuts: ["airy", "hygiene"] },
  /** 속털이 빽빽하고 가슴과 다리에 긴 털이 있는 견종. 긴 털까지 다듬는 것은 확인한 견종에만 적는다 */
  feathered: { fur: "long", cuts: ["feathers", "airy", "hygiene"] },
  shaggy: { fur: "long", cuts: ["airy", "hygiene"] },
  spaniel: { fur: "long", cuts: ["feathers", "hygiene"] },
  cocker: { fur: "long", cuts: ["cocker", "sporting", "hygiene"] },
  papillon: { fur: "long", cuts: ["summer", "hygiene"] },
  longChihuahua: { fur: "long", cuts: ["scissor", "seal", "summer", "hygiene"] },
  /** 긴 털을 자르지 않고 기르는 견종 */
  uncut: { fur: "long", cuts: ["hygiene"] },
  smooth: { fur: "smooth", cuts: ["brush", "hygiene"] },
  wrinkled: { fur: "smooth", cuts: ["wrinkles", "brush", "hygiene"] },
  hairless: { fur: "smooth", cuts: ["hygiene"] },
} satisfies Record<string, Row>;
type Group = keyof typeof BREEDS;

/** 3D 강아지의 영어 견종 이름(tools/dog-model/src/dog_maker/table.py)으로 찾는다. 위에서부터 먼저 맞는 것을 쓴다 */
const NAMES: [RegExp, Group | "maltipoo"][] = [
  [/maltipoo|cockapoo|doodle|poodle mix/, "maltipoo"],
  [/poodle/, "poodle"],
  [/bichon/, "bichon"],
  [/bedlington/, "bedlington"],
  [/portuguese water/, "waterDog"],
  [/wheaten|kerry blue/, "softTerrier"],
  [/maltese/, "maltese"],
  [/shih ?-?tzu|lhasa/, "shihTzu"],
  [/yorkshire|silky terrier/, "yorkshire"],
  [/pekingese/, "pekingese"],
  [/schnauzer/, "schnauzer"],
  [/west highland|cairn|norwich|norfolk/, "westie"],
  [/scottish terrier|sealyham/, "scottie"],
  [/wire fox|airedale|irish terrier|lakeland/, "terrier"],
  [/brussels griffon/, "whiskers"],
  [/border terrier|australian terrier|dandie|affenpinscher|pointing griffon|wire haired dachshund|bouvier/, "wire"],
  [/old english sheepdog/, "sheepdog"],
  [/pomeranian/, "pomeranian"],
  [/japanese spitz|samoyed|eskimo/, "spitz"],
  [/chow/, "chow"],
  [/shetland/, "sheltie"],
  [/corgi/, "corgi"],
  [/papillon/, "papillon"],
  [/long haired chihuahua/, "longChihuahua"],
  [/american cocker|english cocker/, "cocker"],
  [/king charles|long haired dachshund|japanese chin|saluki|borzoi|afghan|komondor|puli|bearded|briard|tibetan terrier|otterhound|spinone|wolfhound|deerhound/, "uncut"],
  [/spaniel|setter/, "spaniel"],
  [/golden retriever|newfoundland/, "feathered"],
  [/flat coated|duck tolling|collie|australian shepherd|bernese|leonberger|pyrenees|kuvasz|tibetan mastiff|caucasian/, "shaggy"],
  [/shiba|jindo|rural dog|dingo|husky|malamute|greenland|akita|shepherd|malinois|groenendael|bernard|keeshond|elkhound|finnish spitz|schipperke|wolfdog|upright ears/, "double"],
  [/hairless|inca orchid|crested/, "hairless"],
  [/pug|bulldog|shar pei|boston|bullmastiff|boxer|bloodhound|basset/, "wrinkled"],
];
/** 프로필에 적힌 견종(entities/pet/breeds.ts의 이름). 치와와와 닥스훈트는 털이 여러 가지라 3D 강아지를 보고 고른다 */
const PROFILE: Record<string, Group | "maltipoo"> = {
  말티푸: "maltipoo", 푸들: "poodle", 비숑: "bichon", 말티즈: "maltese", 시추: "shihTzu", 요크셔테리어: "yorkshire", 포메라니안: "pomeranian",
  퍼그: "wrinkled", 프렌치불독: "wrinkled", 시바견: "double", 진돗개: "double", 웰시코기: "corgi", "골든 리트리버": "feathered",
};
const ANY_FUR = ["치와와", "닥스훈트"];

/** 3D 강아지의 갈래. 이름과 잰 털이 어긋나거나 모르는 이름이면 잰 털로 고른다 */
function groupOf({ kind, curl, mm }: Coat): Group {
  const isShort = mm < SHORT, isCurly = curl > CURLY;
  const named = NAMES.find(([name]) => name.test(kind))?.[1];
  const found = named === "maltipoo" ? (isCurly ? "curlyMix" : "silkyMix") : named;
  if (found === "hairless" || (found && (BREEDS[found].fur === "smooth") === isShort)) return found;
  if (isShort) return "smooth";
  return isCurly ? "curlyMix" : curl < STAND ? "double" : "silkyMix";
}

/** 왜 이 미용들인지, 조심할 것은 없는지 */
function noteOf(group: Group): string | null {
  const { fur, cuts }: Row = BREEDS[group];
  if (group === "uncut") return "긴 털을 자르지 않고 기르는 견종이에요. 실제로 하는 손질만 모았어요.";
  if (fur === "smooth") return "털이 짧아 모양을 내는 컷은 없어요. 대신 실제로 하는 손질을 해 볼 수 있어요.";
  if (fur === "double" || cuts.includes("airy")) return "속털이 빽빽한 아이는 짧게 밀면 털이 고르게 다시 안 자랄 수 있어요. 길이는 미용사와 꼭 상의해 주세요.";
  return null;
}

/**
 * 이 강아지에게 실제로 하는 미용과, 화면에 보여 줄 안내. 정해진 표로만 고른다.
 * 화면에 보이는 것은 사진으로 만든 강아지라서, 프로필의 견종과 털이 아주 다르면 사진 쪽을 따른다. 털이 비슷하면 보호자가 적은 견종이 더 정확하다.
 * @param breed 프로필에 적힌 견종의 이름
 */
export function cutsFor(coat: Coat, breed: string | null): { ids: CutId[]; note: string } {
  const seen = groupOf(coat), { fur } = BREEDS[seen], own = breed === null ? undefined : PROFILE[breed];
  const told = own === "maltipoo" ? (fur === "silky" ? "silkyMix" : "curlyMix") : own;
  const isSame = told === undefined || BREEDS[told].fur === fur;
  const group = told && isSame ? told : seen, { cuts } = BREEDS[group];
  const isOther = !isSame || (breed !== null && ANY_FUR.includes(breed) && (fur === "curly" || fur === "double"));
  const why = isOther ? `사진 속 강아지의 털이 프로필의 견종(${breed})과 달라 보여서, 사진에 맞는 미용으로 골랐어요.` : null;
  return { ids: cuts, note: [why, noteOf(group)].filter(Boolean).join(" ") || "견종과 털에 맞는 미용만 모았어요." };
}
