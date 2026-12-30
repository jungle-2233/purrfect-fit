// 고를 수 있는 컷. 컷은 부위마다 고른 모양의 모음이고, 모양은 어느 강아지에나 같은 값을 쓴다.
// mm이라고 적은 값은 실제 길이, 나머지는 머리 크기에 견준 값이다.

/**
 * 얼굴. puff [옆, 위, 뒤] 머리 공의 두께, chin 턱 밑으로 내려오는 정도(-면 그만큼 올라간다), front 볼이 눈(0)에서 코(1) 쪽으로 나오는 정도,
 * snout 주둥이 두께, wide 주둥이의 옆 두께, beard 수염의 길이, taper +면 위가 -면 아래가 넓은 머리, square 2보다 크면 모난 머리,
 * soft 머리와 주둥이를 잇는 부드러움, least 살 위에 꼭 남길 털, keep 눈과 주둥이의 원래 털을 그대로 두는 정도(없으면 1), more 더 얹는 뭉치 { at [높이, 앞뒤], half }
 */
export const FACES = {
  teddy: { name: "곰돌이", puff: [0.66, 0.56, 0.38], chin: 0.16, front: 0.38, snout: 0.48, wide: 1.3 },
  ball: { name: "하이바", puff: [0.95, 0.85, 0.6], chin: 0.3, front: 0.4, snout: 0.38, wide: 1.25 },
  big: { name: "빅 하이바", puff: [1.25, 1.1, 0.8], chin: 0.45, front: 0.46, snout: 0.42, wide: 1.3 },
  baby: { name: "베이비", puff: [0.36, 0.32, 0.22], chin: 0.05, front: 0.26, snout: 0.3, wide: 1.2, least: 0.14 },
  bun: { name: "찐빵", puff: [0.92, 0.42, 0.4], chin: 0.22, front: 0.46, snout: 0.46, wide: 1.45, taper: -0.14 },
  mushroom: { name: "양송이", puff: [1.0, 0.8, 0.6], chin: -0.35, front: 0.26, snout: 0.26, taper: 0.1, square: 2.3, soft: 0.8 },
  broccoli: { name: "브로콜리", puff: [0.78, 1.2, 0.55], chin: -0.35, front: 0.26, snout: 0.26, taper: 0.18, soft: 0.8 },
  bob: { name: "단발", puff: [0.72, 0.35, 0.35], chin: 0.16, front: 0.1, snout: 0.36, taper: -0.2, square: 2.8 },
  clean: { name: "주둥이를 민", keep: 0.35, puff: [0.42, 0.95, 0.5], chin: -0.95, front: 0.04, snout: 0.05, least: 0.07, soft: 0.25 },
  beard: { name: "수염", keep: 0.4, puff: [0.2, 0.16, 0.14], chin: -0.35, front: 0.05, snout: 0.36, wide: 1.1, beard: 0.55, least: 0.1, soft: 0.25 },
  mohawk: { name: "모히칸", puff: [0.24, 0.22, 0.2], chin: 0, front: 0.18, snout: 0.28, least: 0.12, more: [{ at: [0.95, -0.1], half: [0.34, 0.85, 1.05] }] },
  apple: { name: "사과머리", puff: [0.44, 0.34, 0.26], chin: 0.08, front: 0.3, snout: 0.38, more: [{ at: [1.62, 0.15], half: [0.44, 0.52, 0.44] }] },
  alpaca: { name: "알파카", puff: [0.48, 1.15, 0.34], chin: -0.05, front: 0.22, snout: 0.38, taper: 0.05, square: 2.4 },
  cone: { name: "고깔", puff: [0.5, 1.35, 0.4], chin: 0.05, front: 0.3, snout: 0.42, taper: -0.38, square: 1.7 },
  fox: { name: "여우", puff: [0.62, 0.24, 0.3], chin: 0.02, front: 0.12, snout: 0.16, least: 0.12, taper: -0.12, soft: 0.8 },
};

/** 귀. mm 귀털, long 귀 끝 아래로 더 내려오는 길이, tassel 끝에만 남기고 위는 민 귀, round 동그란 공. 귀 길이의 반보다 이만큼(mm) 큰 반지름, size 귀를 접은 정도(1이면 그대로. 털 길이도 같이 줄어든다), out 머리에서 벌어지는 각도(없으면 머리에 붙인다) */
export const EARS = {
  in: { name: "머리에 묻은 귀", mm: 0, hidden: true },
  fold: { name: "접어 넣은 귀", mm: 0, hidden: true, size: 0.45 },
  soft: { name: "둥근 귀", mm: 14 },
  short: { name: "짧은 귀", mm: 6 },
  long: { name: "긴 귀", mm: 18, long: 26 },
  pop: { name: "톡 튀어나온 귀", mm: 13, out: 16 },
  koala: { name: "코알라 귀", mm: 15, round: 12, size: 0.78, out: 42 },
  bear: { name: "곰 귀", mm: 15, round: 9, size: 0.7, out: 62 },
  butterfly: { name: "나비 귀", mm: 22, long: 12, out: 30 },
  tassel: { name: "술 달린 귀", mm: 17, long: 6, tassel: true },
};

/** 몸. mm 몸털, neck 목털, skirt 옆구리 아래로 늘어지는 털, coat 앞쪽 절반에 남긴 털 */
export const BODIES = {
  plush: { name: "보통 몸", mm: 15, neck: 24 },
  short: { name: "짧은 몸", mm: 9, neck: 20 },
  trim: { name: "아주 짧은 몸", mm: 5, neck: 11 },
  full: { name: "풍성한 몸", mm: 27, neck: 36 },
  mane: { name: "갈기 두른 몸", mm: 13, neck: 42 },
  skirt: { name: "치마 두른 몸", mm: 7, neck: 14, skirt: 42 },
  coat: { name: "재킷 입은 몸", mm: 5, neck: 34, coat: 27 },
};

/** 다리. thick은 [발(0)에서 다리 위(1)까지의 자리, 털 두께 mm] */
export const LEGS = {
  tube: { name: "통통한 다리", thick: [[0, 19], [1, 19]] },
  slim: { name: "짧은 다리", thick: [[0, 8], [1, 8]] },
  chubby: { name: "두꺼운 다리", thick: [[0, 27], [1, 25]] },
  bell: { name: "나팔바지 다리", thick: [[0, 34], [0.3, 28], [0.85, 12], [1, 12]] },
  boots: { name: "부츠 다리", thick: [[0, 24], [0.3, 25], [0.42, 6], [1, 7]] },
  pom: { name: "방울 다리", thick: [[0, 5], [0.07, 6], [0.16, 27], [0.36, 27], [0.46, 5], [1, 6]] },
};

/** 꼬리. pom은 끝에 남기는 동그란 공의 반지름 */
export const TAILS = {
  fluffy: { name: "북슬한 꼬리", mm: 32 },
  short: { name: "짧은 꼬리", mm: 11 },
  pom: { name: "방울 꼬리", mm: 5, pom: 30 },
  plume: { name: "긴 꼬리", mm: 52 },
};

const cut = (name, face, ears, body, legs, tail) => ({ name, face, ears, body, legs, tail });

/** 이름 있는 컷 */
export const CUTS = {
  teddy: cut("곰돌이컷", "teddy", "soft", "plush", "tube", "fluffy"),
  helmet: cut("하이바컷", "ball", "in", "short", "tube", "fluffy"),
  bigHelmet: cut("빅 하이바컷", "big", "in", "short", "chubby", "fluffy"),
  earPop: cut("귀툭튀컷", "teddy", "pop", "short", "tube", "pom"),
  baby: cut("쁘띠 베이비컷", "baby", "soft", "short", "tube", "fluffy"),
  bun: cut("찐빵컷", "bun", "in", "plush", "chubby", "pom"),
  mushroom: cut("양송이컷", "mushroom", "fold", "short", "tube", "pom"),
  broccoli: cut("브로콜리컷", "broccoli", "fold", "short", "tube", "pom"),
  candy: cut("캔디컷", "teddy", "koala", "trim", "tube", "pom"),
  koala: cut("코알라컷", "baby", "koala", "short", "chubby", "pom"),
  bear: cut("아기곰컷", "teddy", "bear", "plush", "chubby", "pom"),
  sporting: cut("스포팅컷", "teddy", "soft", "trim", "tube", "fluffy"),
  boots: cut("부츠컷", "teddy", "soft", "trim", "boots", "pom"),
  bell: cut("나팔바지컷", "ball", "in", "trim", "bell", "pom"),
  butterfly: cut("나비귀컷", "baby", "butterfly", "trim", "bell", "plume"),
  bob: cut("단발컷", "bob", "long", "short", "tube", "fluffy"),
  skirt: cut("치마컷", "bob", "long", "skirt", "tube", "plume"),
  apple: cut("사과머리컷", "apple", "long", "short", "tube", "plume"),
  cone: cut("고깔컷", "cone", "soft", "short", "tube", "pom"),
  mohawk: cut("모히칸컷", "mohawk", "short", "trim", "boots", "pom"),
  alpaca: cut("알파카컷", "alpaca", "soft", "full", "chubby", "fluffy"),
  seal: cut("물개컷", "fox", "short", "trim", "slim", "pom"),
  fox: cut("여우컷", "fox", "short", "mane", "tube", "plume"),
  lion: cut("라이언컷", "ball", "in", "coat", "boots", "pom"),
  schnauzer: cut("슈나우저컷", "beard", "short", "skirt", "tube", "short"),
  bedlington: cut("베들링턴컷", "alpaca", "tassel", "trim", "tube", "short"),
  lamb: cut("램클립", "clean", "soft", "short", "chubby", "pom"),
  poodle: cut("푸들 클립", "clean", "long", "coat", "pom", "pom"),
  summer: cut("썸머컷", "baby", "short", "trim", "slim", "short"),
};

const pick = (list, one) => (typeof one === "string" ? list[one] : one);
/** 부위의 이름으로 적힌 컷을 모양의 값으로 바꾼다. 이름 대신 값을 바로 적은 컷도 된다 */
export const readCut = ({ face, ears, body, legs, tail }) => ({ face: pick(FACES, face), ears: pick(EARS, ears), body: pick(BODIES, body), legs: pick(LEGS, legs), tail: pick(TAILS, tail) });
