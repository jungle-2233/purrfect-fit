// 고를 수 있는 컷. 미용 글에 이름과 모양이 함께 나오는 컷만 둔다(글의 주소는 features/pet-agent/groom/cutsFor.ts). 컷은 부위마다 고른 모양의 모음이고, 모양은 어느 강아지에나 같은 값을 쓴다.
// mm이라고 적은 값은 실제 길이, 나머지는 머리 크기에 견준 값이다.

/** 자르지 않고 원래 털을 그대로 두는 부위. share는 남기는 길이의 몫(1이면 그대로), paw는 발에 남기는 몫 */
const OWN = { name: "그대로", own: true, share: 1 };

/**
 * 얼굴. puff [옆, 위, 뒤] 머리 공의 두께, chin 턱 밑으로 내려오는 정도(-면 그만큼 올라간다), front 볼이 눈(0)에서 코(1) 쪽으로 나오는 정도,
 * snout 주둥이 두께, wide 주둥이의 옆 두께, beard 수염의 길이, whisker 코 양옆 콧수염의 크기, taper +면 위가 -면 아래가 넓은 머리,
 * square 2보다 크면 모난 머리, soft 머리와 주둥이를 잇는 부드러움, least 살 위에 꼭 남길 털, keep 눈과 주둥이의 원래 털을 그대로 두는 정도(없으면 1), loose 삐져나와 포슬한 털의 길이
 */
export const FACES = {
  own: OWN,
  teddy: { name: "곰돌이", keep: 0.7, puff: [0.46, 0.44, 0.3], chin: 0.1, front: 0.3, snout: 0.5, wide: 1.35, soft: 0.4 },
  small: { name: "귀를 뺀 작은", keep: 0.45, puff: [0.24, 0.6, 0.28], chin: 0.05, front: 0.22, snout: 0.38, wide: 1.2, soft: 0.4 },
  ball: { name: "하이바", puff: [1.0, 0.92, 0.65], chin: 0.32, front: 0.42, snout: 0.4, wide: 1.3 },
  baby: { name: "베이비", keep: 0.6, puff: [0.5, 0.62, 0.26], chin: 0.02, front: 0.3, snout: 0.3, wide: 1.2, least: 0.14 },
  short: { name: "알머리", keep: 0.7, puff: [0.34, 0.28, 0.2], chin: 0.06, front: 0.26, snout: 0.32, wide: 1.25, least: 0.14 },
  mustache: { name: "무스타슈", keep: 0.2, puff: [0.12, 0.2, 0.14], chin: -0.9, front: -0.1, snout: 0.12, wide: 1, whisker: 0.72, least: 0.08, soft: 0.2 },
  broccoli: { name: "브로콜리", keep: 0.3, puff: [1.15, 1.2, 0.75], chin: -0.22, front: -0.05, snout: 0.16, wide: 1, least: 0.12, soft: 0.2 },
  clean: { name: "주둥이를 민", keep: 0.35, puff: [0.42, 0.95, 0.5], chin: -0.95, front: 0.04, snout: 0.05, least: 0.07, soft: 0.25 },
  beard: { name: "수염", keep: 0.4, puff: [0.2, 0.16, 0.14], chin: -0.35, front: 0.05, snout: 0.36, wide: 1.1, beard: 0.55, least: 0.1, soft: 0.25 },
  tidy: { name: "동글게 다듬은", keep: 0.25, puff: [0.42, 0.4, 0.26], chin: 0.1, front: 0.3, snout: 0.44, wide: 1.4, least: 0.14, soft: 0.45 },
  cloud: { name: "민들레", puff: [1.1, 0.95, 0.8], chin: 0.45, front: 0.36, snout: 0.46, wide: 1.4, soft: 0.7, loose: 0.7 },
  dome: { name: "이마만 둥근", keep: 0.35, puff: [0.34, 0.66, 0.34], chin: -0.85, front: 0.04, snout: 0.07, least: 0.07, soft: 0.25 },
  crest: { name: "모히칸", keep: 0.3, puff: [-0.24, 1.0, 0.46], chin: -0.9, front: 0.06, snout: 0.07, least: 0.08, soft: 0.2 },
  neat: { name: "짧게 민", keep: 0.35, puff: [0.16, 0.14, 0.12], chin: -0.04, front: 0.1, snout: 0.18, wide: 1.1, least: 0.13, soft: 0.4 },
  globe: { name: "동그란", keep: 0.7, puff: [0.6, 0.42, 0.44], chin: 0.3, front: 0.22, snout: 0.26, wide: 1.2, soft: 0.6 },
  fox: { name: "여우", puff: [0.24, 0.16, 0.22], chin: 0, front: 0.02, snout: 0.1, least: 0.1, soft: 0.5 },
  mane: { name: "갈기 두른", keep: 0.7, puff: [0.72, 0.46, 0.6], chin: 0.5, front: 0.16, snout: 0.3, wide: 1.2, soft: 0.5 },
  arch: { name: "베들링턴", puff: [0.3, 1.05, 0.3], chin: -0.05, front: 0.3, snout: 0.36, taper: 0.05, square: 2.4 },
  brick: { name: "네모난 테리어", keep: 0.4, puff: [0.14, 0.12, 0.12], chin: -0.3, front: 0.05, snout: 0.34, wide: 1.05, beard: 0.34, least: 0.1, soft: 0.25 },
  seal: { name: "물개", puff: [0.5, 0.3, 0.34], chin: 0.2, front: 0.2, snout: 0.2, least: 0.12, taper: -0.16, soft: 0.8 },
};

/** 귀. mm 귀털, long 귀 끝 아래로 더 내려오는 길이, tassel 끝에만 남기고 위는 민 귀, round 동그란 공의 반지름(머리 크기에 견준 값), size 귀를 접은 정도(1이면 그대로. 털 길이도 같이 줄어든다), out 머리에서 벌어지는 각도(없으면 머리에 붙인다) */
export const EARS = {
  own: OWN,
  in: { name: "머리에 묻은 귀", mm: 0, hidden: true },
  soft: { name: "둥근 귀", mm: 14, size: 0.82 },
  short: { name: "짧은 귀", mm: 5, size: 0.86 },
  up: { name: "끝을 둥글린 선 귀", mm: 5 },
  bob: { name: "단발 귀", mm: 14, long: 22 },
  long: { name: "긴 귀", mm: 18, long: 26 },
  pop: { name: "톡 튀어나온 귀", mm: 15, round: 0.68, size: 0.66, out: 60 },
  free: { name: "다듬기만 한 귀", mm: 11, size: 0.95 },
  wing: { name: "공 밖으로 보이는 귀", mm: 26, long: 6, out: 14 },
  tassel: { name: "술 달린 귀", mm: 17, long: 6, tassel: true },
  puff: { name: "부풀린 귀", mm: 22, round: 1, size: 0.8, out: 36 },
};

/** 몸. mm 몸털, neck 목털, skirt 옆구리 아래로 늘어지는 털, coat 앞쪽 절반에 남긴 털, chest 가슴 앞에 남긴 털, hips 엉덩이 위에 남긴 방울 두 개의 반지름, buns 양쪽 엉덩이를 둥글게 부풀린 반지름 */
export const BODIES = {
  own: OWN,
  airy: { ...OWN, name: "속털을 뺀 몸", share: 0.74 },
  flat: { ...OWN, name: "결을 눕힌 몸", share: 0.8 },
  plush: { name: "보통 몸", mm: 15, neck: 24 },
  short: { name: "짧은 몸", mm: 9, neck: 18 },
  trim: { name: "아주 짧은 몸", mm: 5, neck: 11 },
  even: { name: "고르게 다듬은 몸", mm: 17, neck: 26 },
  sleek: { name: "매끈한 몸", mm: 12, neck: 17 },
  round: { name: "둥글게 다듬은 몸", mm: 25, neck: 44 },
  shaved: { name: "바짝 민 몸", mm: 4, neck: 6 },
  mane: { name: "갈기 두른 몸", mm: 5, neck: 68, chest: 40 },
  apron: { name: "치마 두른 몸", mm: 7, neck: 13, skirt: 48 },
  line: { name: "긴 털만 다듬은 몸", mm: 18, neck: 26 },
  buns: { name: "엉덩이가 둥근 몸", mm: 13, neck: 22, buns: 60 },
  half: { name: "뒤만 민 몸", mm: 3, neck: 34, coat: 30 },
  back: { name: "등만 짧은 몸", mm: 5, neck: 9, skirt: 42 },
  coat: { name: "재킷 입은 몸", mm: 3, neck: 52, coat: 46, hips: 34 },
};

/** 다리. thick은 [발(0)에서 다리 위(1)까지의 자리, 털 두께 mm]. rear는 뒷다리만 다를 때 */
export const LEGS = {
  own: OWN,
  paw: { ...OWN, name: "발만 다듬은 다리", paw: 0.4 },
  tube: { name: "통통한 다리", thick: [[0, 18], [1, 18]] },
  slim: { name: "짧은 다리", thick: [[0, 9], [1, 10]] },
  bat: { name: "아래가 통통한 다리", thick: [[0, 27], [0.35, 24], [1, 15]] },
  wide: { name: "바지처럼 풍성한 다리", thick: [[0, 31], [0.3, 30], [0.75, 27], [1, 20]] },
  boot: { name: "부츠 신은 다리", thick: [[0, 36], [0.22, 31], [0.46, 9], [1, 7]] },
  sock: { name: "발만 민 다리", thick: [[0, 3], [0.1, 4], [0.19, 20], [1, 19]] },
  bare: { name: "바짝 민 다리", thick: [[0, 5], [1, 6]] },
  trimmed: { name: "긴 털만 다듬은 다리", thick: [[0, 4], [0.14, 6], [0.5, 9], [1, 15]] },
  front: { name: "앞다리만 남긴 다리", thick: [[0, 15], [1, 20]], rear: [[0, 14], [0.2, 14], [0.3, 4], [1, 3]] },
  pom: { name: "방울 다리", thick: [[0, 4], [0.07, 5], [0.15, 28], [0.36, 28], [0.46, 4], [1, 5]] },
};

/** 꼬리. pom은 끝에 남기는 동그란 공의 반지름 */
export const TAILS = {
  own: OWN,
  airy: { ...OWN, name: "속털을 뺀 꼬리", share: 0.84 },
  fluffy: { name: "북슬한 꼬리", mm: 32 },
  short: { name: "짧은 꼬리", mm: 11 },
  pom: { name: "방울 꼬리", mm: 5, pom: 30 },
  tidy: { name: "끝만 다듬은 꼬리", mm: 30 },
  plume: { name: "긴 꼬리", mm: 52 },
};

const cut = (name, note, face, ears, body, legs, tail, view = "face", more = {}) => ({ name, note, face, ears, body, legs, tail, view, ...more });
/** 모양은 거의 그대로인 손질. act는 고르면 강아지가 하는 몸짓(animated/acts.js), snap은 그림을 그 몸짓의 몇 초째에 찍을지(없으면 서 있는 모습) */
const care = (name, note, act, { body = "own", legs = "own", tail = "own", view = "body", snap } = {}) => cut(name, note, "own", "own", body, legs, tail, view, { act, snap });

/**
 * 이름 있는 컷과 손질. note는 모양을 한 줄로 적은 말, view는 모양이 가장 잘 보이는 쪽(booth.js의 VIEWS), only는 원래 털보다 길어지지 않게 다듬기만 하는 컷
 * 이름은 미용실에서 쓰는 말이라, 견종마다 모양이 다른 "가위컷"과 "기본 미용"은 여러 번 나온다.
 */
export const CUTS = {
  teddy: cut("곰돌이컷", "얼굴과 귀를 곰 인형처럼 동글게", "teddy", "soft", "plush", "tube", "fluffy"),
  helmet: cut("하이바컷", "귀까지 하나로 이어 헬멧처럼 크게 둥글게", "ball", "in", "short", "bat", "fluffy"),
  bichon: cut("비숑컷", "비숑처럼 머리를 큰 공 모양으로", "ball", "in", "short", "tube", "pom"),
  earPop: cut("귀툭튀컷", "얼굴은 작게, 귀만 따로 동글게", "small", "pop", "short", "bat", "fluffy"),
  almeori: cut("알머리컷", "얼굴은 짧고 동글게, 귀는 단발로", "short", "bob", "even", "tube", "plume"),
  baby: cut("베이비컷", "이마를 도톰하게, 귀는 짧게", "baby", "short", "short", "tube", "fluffy"),
  mustache: cut("무스타슈컷", "입가 털을 콧수염처럼 도톰하게", "mustache", "short", "short", "tube", "fluffy"),
  broccoli: cut("브로콜리컷", "주둥이는 짧게, 머리는 아주 크게", "broccoli", "in", "trim", "slim", "pom"),
  candy: cut("캔디컷", "양쪽 귀를 풍성하게 부풀려서", "small", "puff", "trim", "bat", "pom"),
  sporting: cut("스포팅", "몸은 짧게, 다리는 통통한 원통으로", "short", "bob", "trim", "tube", "fluffy", "body"),
  continental: cut("콘티넨탈 클립", "다리와 엉덩이에 방울, 대회용", "clean", "long", "coat", "pom", "pom", "body"),
  seal: cut("물개컷", "얼굴에서 가슴까지 경계 없이 매끈하게", "seal", "short", "sleek", "slim", "fluffy", "body"),
  showline: cut("쇼라인컷", "등은 짧게, 수염과 다리털은 길게", "beard", "short", "back", "tube", "short", "body"),
  ridge: cut("리지컷", "얼굴은 동글게, 다리는 원통으로", "tidy", "short", "trim", "tube", "short"),
  dandelion: cut("민들레컷", "민들레 홀씨처럼 얼굴을 아주 크고 포슬하게", "cloud", "wing", "short", "bat", "fluffy"),
  helmetSporting: cut("스포팅 하이바", "몸과 다리는 짧게, 머리만 크고 둥글게", "ball", "in", "trim", "slim", "fluffy", "body"),
  scissor: cut("전체 가위컷", "온몸을 가위로 고르고 둥글게", "globe", "soft", "even", "tube", "fluffy", "body"),
  lamb: cut("램 컷", "얼굴과 발은 짧게, 이마와 다리는 둥글게", "dome", "long", "short", "sock", "pom", "body"),
  mohican: cut("모히칸컷", "가운데만 높이 세우고 귀는 길게", "crest", "long", "trim", "tube", "pom"),
  pantalon: cut("판타롱", "몸은 짧게, 다리는 바지를 입은 듯 풍성하게", "short", "bob", "trim", "wide", "fluffy", "body"),
  boots: cut("부츠컷", "발목 아래만 부츠를 신은 듯 도톰하게", "short", "bob", "trim", "boot", "fluffy", "body"),
  summer: cut("썸머컷", "얼굴부터 다리까지 온몸을 시원하게 짧게", "neat", "free", "shaved", "bare", "short", "body"),
  skirt: cut("치마컷", "등은 짧게, 옆구리 아래는 치마처럼 길게", "teddy", "short", "apron", "tube", "fluffy", "body"),
  pomRound: cut("포메컷", "풍성함은 살리고 온몸을 공처럼 둥글게", "globe", "soft", "round", "slim", "plume", "body"),
  fox: cut("여우컷", "뾰족한 입매를 살리고 볼과 몸은 짧게", "fox", "short", "sleek", "slim", "fluffy"),
  lion: cut("라이언컷", "몸은 짧게, 얼굴 둘레 갈기는 풍성하게", "mane", "short", "mane", "slim", "plume", "body"),
  buns: cut("엉뽕컷", "엉덩이를 식빵처럼 빵빵하고 둥글게", "own", "own", "buns", "slim", "short", "rear"),
  feathers: cut("라인 정리", "가슴, 다리, 꼬리의 긴 털만 가지런하게", "own", "own", "line", "trimmed", "tidy", "body", { only: true }),
  cocker: cut("라인컷", "등은 짧게, 귀와 배와 다리는 길게", "dome", "long", "back", "tube", "short", "body"),
  beardSummer: cut("썸머컷", "수염과 눈썹만 남기고 온몸을 짧게", "beard", "short", "shaved", "bare", "short", "body"),
  cottage: cut("가위컷", "얼굴은 동그랗게, 몸은 짧고 다리는 도톰하게", "globe", "soft", "sleek", "tube", "short"),
  cottageSkirt: cut("기본 미용", "등은 짧게, 얼굴은 둥글게, 배와 다리털은 길게", "globe", "soft", "back", "tube", "short", "body"),
  scottie: cut("기본 미용", "수염은 길게, 등은 짧게, 배에는 치마털을", "beard", "short", "apron", "tube", "short", "body"),
  terrier: cut("기본 미용", "몸은 짧게, 네모난 얼굴에 수염, 다리는 원통으로", "brick", "short", "trim", "tube", "short", "body"),
  whiskers: cut("기본 미용", "둥근 수염은 남기고 몸은 짧게", "brick", "short", "sleek", "slim", "short"),
  bedlington: cut("베들링턴 미용", "이마부터 코까지 둥글게, 귀 끝에는 술", "arch", "tassel", "trim", "tube", "short", "side"),
  waterLion: cut("라이언 클립", "허리 뒤와 주둥이는 바짝, 꼬리 끝에 방울", "dome", "bob", "half", "front", "pom", "body"),
  airy: care("속털 빼기", "빗질로 죽은 속털을 빼서 가볍고 날씬하게", "shake", { body: "airy", legs: "paw", tail: "airy" }),
  brush: care("빗질", "고무 빗으로 죽은 털을 빼서 결을 매끈하게", "joy", { body: "flat" }),
  hygiene: care("목욕과 위생 미용", "목욕하고 발바닥 털, 발톱, 귀를 손질", "shake", { legs: "paw", view: "face", snap: 0.88 }),
  wrinkles: care("주름 닦기", "얼굴 주름 사이를 닦고 잘 말리기", "puzzled", { view: "face", snap: 0.8 }),
};

const pick = (list, one) => (typeof one === "string" ? list[one] : one);
/** 부위의 이름으로 적힌 컷을 모양의 값으로 바꾼다. 이름 대신 값을 바로 적은 컷도 된다 */
export const readCut = ({ face, ears, body, legs, tail }) => ({ face: pick(FACES, face), ears: pick(EARS, ears), body: pick(BODIES, body), legs: pick(LEGS, legs), tail: pick(TAILS, tail) });
