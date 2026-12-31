// 고를 수 있는 컷. 미용 글에 이름과 모양이 함께 나오는 컷만 둔다(글의 주소는 features/pet-agent/groom/cutsFor.ts). 컷은 부위마다 고른 모양의 모음이고, 모양은 어느 강아지에나 같은 값을 쓴다.
// mm이라고 적은 값은 실제 길이, 나머지는 머리 크기에 견준 값이다.

/**
 * 얼굴. puff [옆, 위, 뒤] 머리 공의 두께, chin 턱 밑으로 내려오는 정도(-면 그만큼 올라간다), front 볼이 눈(0)에서 코(1) 쪽으로 나오는 정도,
 * snout 주둥이 두께, wide 주둥이의 옆 두께, beard 수염의 길이, whisker 코 양옆 콧수염의 크기, taper +면 위가 -면 아래가 넓은 머리,
 * soft 머리와 주둥이를 잇는 부드러움, least 살 위에 꼭 남길 털, keep 눈과 주둥이의 원래 털을 그대로 두는 정도(없으면 1)
 */
export const FACES = {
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
  seal: { name: "물개", puff: [0.5, 0.3, 0.34], chin: 0.2, front: 0.2, snout: 0.2, least: 0.12, taper: -0.16, soft: 0.8 },
};

/** 귀. mm 귀털, long 귀 끝 아래로 더 내려오는 길이, round 동그란 공의 반지름(머리 크기에 견준 값), size 귀를 접은 정도(1이면 그대로. 털 길이도 같이 줄어든다), out 머리에서 벌어지는 각도(없으면 머리에 붙인다) */
export const EARS = {
  in: { name: "머리에 묻은 귀", mm: 0, hidden: true },
  soft: { name: "둥근 귀", mm: 14, size: 0.82 },
  short: { name: "짧은 귀", mm: 5, size: 0.86 },
  up: { name: "끝을 둥글린 선 귀", mm: 5 },
  bob: { name: "단발 귀", mm: 14, long: 22 },
  long: { name: "긴 귀", mm: 18, long: 26 },
  pop: { name: "톡 튀어나온 귀", mm: 15, round: 0.68, size: 0.66, out: 60 },
  puff: { name: "부풀린 귀", mm: 22, round: 1, size: 0.8, out: 36 },
};

/** 몸. mm 몸털, neck 목털, skirt 옆구리 아래로 늘어지는 털, coat 앞쪽 절반에 남긴 털, hips 엉덩이 위에 남긴 방울 두 개의 반지름 */
export const BODIES = {
  plush: { name: "보통 몸", mm: 15, neck: 24 },
  short: { name: "짧은 몸", mm: 9, neck: 18 },
  trim: { name: "아주 짧은 몸", mm: 5, neck: 11 },
  even: { name: "고르게 다듬은 몸", mm: 17, neck: 26 },
  sleek: { name: "매끈한 몸", mm: 12, neck: 17 },
  back: { name: "등만 짧은 몸", mm: 5, neck: 9, skirt: 42 },
  coat: { name: "재킷 입은 몸", mm: 3, neck: 52, coat: 46, hips: 34 },
};

/** 다리. thick은 [발(0)에서 다리 위(1)까지의 자리, 털 두께 mm] */
export const LEGS = {
  tube: { name: "통통한 다리", thick: [[0, 18], [1, 18]] },
  slim: { name: "짧은 다리", thick: [[0, 9], [1, 10]] },
  bat: { name: "아래가 통통한 다리", thick: [[0, 27], [0.35, 24], [1, 15]] },
  pom: { name: "방울 다리", thick: [[0, 4], [0.07, 5], [0.15, 28], [0.36, 28], [0.46, 4], [1, 5]] },
};

/** 꼬리. pom은 끝에 남기는 동그란 공의 반지름 */
export const TAILS = {
  fluffy: { name: "북슬한 꼬리", mm: 32 },
  short: { name: "짧은 꼬리", mm: 11 },
  pom: { name: "방울 꼬리", mm: 5, pom: 30 },
  plume: { name: "긴 꼬리", mm: 52 },
};

const cut = (name, note, face, ears, body, legs, tail, view = "face") => ({ name, note, face, ears, body, legs, tail, view });

/** 이름 있는 컷. note는 모양을 한 줄로 적은 말, view는 모양이 가장 잘 보이는 쪽(booth.js의 VIEWS) */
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
};

const pick = (list, one) => (typeof one === "string" ? list[one] : one);
/** 부위의 이름으로 적힌 컷을 모양의 값으로 바꾼다. 이름 대신 값을 바로 적은 컷도 된다 */
export const readCut = ({ face, ears, body, legs, tail }) => ({ face: pick(FACES, face), ears: pick(EARS, ears), body: pick(BODIES, body), legs: pick(LEGS, legs), tail: pick(TAILS, tail) });
