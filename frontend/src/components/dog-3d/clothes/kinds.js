// 옷 종류마다 미리 정해 둔 틀. 상품(item.json)에는 종류(kind)와 사이즈표, 무늬, 그리고 이 틀과 다른 점만 적는다.
// 같은 종류라도 상품마다 목 높이, 소매 길이, 밑단 모양, 두께, 누빔, 부품을 다르게 적으면 다른 옷이 된다.

// 밑단 모양: 등 가운데 → 옆선으로 가면서 등 길이의 몇 배까지 내려오는지
const ROUND = [1, 1.0, 0.998, 0.994, 0.984, 0.965, 0.93, 0.87, 0.77];
const STRAIGHT = [1, 1, 1, 1, 0.996, 0.988, 0.972, 0.945, 0.9];
const DEEP = [1, 1.004, 1.012, 1.02, 1.024, 1.016, 0.99, 0.93, 0.82]; // 옆이 뒤로 더 내려온다
// 목솔기 → 밑단의 폭
const FITTED = [0.74, 0.86, 0.94, 0.98, 1, 1, 0.99, 0.975, 0.955, 0.925, 0.88, 0.82];
const BOXY = [0.72, 0.84, 0.93, 0.98, 1, 1, 1, 1, 0.99, 0.98, 0.96, 0.93];

/** 등 가운데에서 양쪽으로 x cm씩 떨어진 자리들 */
const pairs = (x, rows) =>
  rows.flatMap((y) => [
    [-x, y],
    [x, y],
  ]);

/**
 * menu = 쇼핑몰의 의류·패션 메뉴 이름(features/catalog/categoryMenu.ts)
 * templateType = 옷을 만드는 틀(wear.js의 TEMPLATES)
 * usual = 사이즈표에 없을 때 등 길이의 몇 배로 볼지(짐작). collar = 세운 목 높이, sleeve = 소매 길이
 * material: thicknessMm 두께, weave 몸판의 결, trim 시보리의 결(weave.js), bump 무늬 그림의 결이 도드라지는 정도
 *   stitch 박음질(stitches.js) { lines 나란히 박은 줄 수, everyMm 땀 간격, color 실 색. 없으면 옷감 색 }. null이면 없다
 * shape: hem·width 밑단과 폭, hemBand 밑단 띠(등 길이의 몇 배), cuff 소매 끝 띠(소매 길이의 몇 배)
 * relief = 누빔(relief.js), parts = 붙이는 부품(parts.js)
 */
export const KINDS = {
  "padding-vest": {
    menu: "패딩·코트",
    label: "패딩 조끼",
    templateType: "vest",
    usual: { collar: 0.13 },
    material: { thicknessMm: 7, weave: "nylon" },
    shape: { hem: DEEP, width: BOXY },
    relief: { kind: "rows", everyCm: 5.2, highMm: 6 },
  },
  "padding-hood": {
    menu: "패딩·코트",
    label: "후드 패딩",
    templateType: "tshirt",
    usual: { sleeve: 0.3 },
    material: { thicknessMm: 6, weave: "nylon", trim: "rib" },
    shape: { hem: ROUND, width: BOXY, cuff: 0.2 },
    relief: { kind: "rows", everyCm: 4.4, highMm: 5 },
    parts: { hood: { thickMm: 6 }, zipper: { fromCm: 8 } },
  },
  "harness-padding": {
    menu: "패딩·코트",
    label: "하네스 패딩",
    templateType: "vest",
    usual: { collar: 0.1 },
    material: { thicknessMm: 5, weave: "nylon" },
    shape: { hem: ROUND, width: BOXY },
    relief: { kind: "rows", everyCm: 6.5, highMm: 4.5 },
    parts: { ring: { atCm: [0, 7] } },
  },
  coat: {
    menu: "패딩·코트",
    label: "코트",
    templateType: "tshirt",
    usual: { sleeve: 0.38 },
    material: { thicknessMm: 4, weave: "wool" },
    shape: { hem: STRAIGHT, width: BOXY },
    parts: {
      lapel: { leafCm: 4.6, pointCm: 1.6, open: "back" },
      buttons: { atCm: pairs(2.2, [8.5, 13]), widthCm: 1.6, color: "#4a3526" },
      pockets: { atCm: pairs(6, [17.5]), widthCm: 5.2, heightCm: 4.8, flapCm: 1.7 },
    },
  },
  mustang: {
    menu: "패딩·코트",
    label: "무스탕",
    templateType: "vest",
    material: { thicknessMm: 6, weave: "wool", trim: "fleece" },
    shape: { hem: ROUND, width: BOXY, hemBand: 0.08 },
    parts: { lapel: { leafCm: 4.4, open: "front", fluffy: true }, ring: { atCm: [0, 8] } },
  },
  "fleece-zip": {
    menu: "패딩·코트",
    label: "후리스 집업",
    templateType: "tshirt",
    usual: { collar: 0.14, sleeve: 0.36 },
    material: { thicknessMm: 5, weave: "fleece" },
    shape: { hem: STRAIGHT, width: BOXY },
    parts: { zipper: { tapeColor: "#7b5b40" } },
  },
  windbreaker: {
    menu: "패딩·코트",
    label: "바람막이",
    templateType: "tshirt",
    usual: { sleeve: 0.4 },
    material: { thicknessMm: 1.4, weave: "nylon" },
    shape: { hem: STRAIGHT, width: BOXY, hemBand: 0.07, cuff: 0.16 },
    parts: { hood: { thickMm: 1.6 }, zipper: { fromCm: 7.5, tapeColor: "#f2f2ee" } },
  },
  raincoat: {
    menu: "패딩·코트",
    label: "우비",
    templateType: "tshirt",
    usual: { sleeve: 0.34 },
    material: { thicknessMm: 1.6, weave: "vinyl" },
    shape: { hem: DEEP, width: BOXY },
    parts: {
      hood: { thickMm: 2 },
      buttons: {
        atCm: [
          [0, 11],
          [0, 16],
          [0, 21],
        ],
        widthCm: 1.4,
        color: "#f7f3e6",
      },
    },
  },
  poncho: {
    menu: "패딩·코트",
    label: "망토·판초",
    templateType: "poncho", // 부품과 옷감의 결은 아직 못 붙인다. 모양은 사진에서 잰 비율로 만든다
    material: { thicknessMm: 3 },
  },
  "quilted-vest": {
    menu: "조끼",
    label: "누빔 조끼",
    templateType: "vest",
    material: { thicknessMm: 3.4, weave: "cotton", trim: "cotton" },
    shape: { hem: ROUND, width: FITTED, hemBand: 0.035 },
    relief: { kind: "diamond", everyCm: 4, highMm: 2.4 },
  },
  "tweed-vest": {
    menu: "조끼",
    label: "트위드 조끼",
    templateType: "vest",
    material: { thicknessMm: 3, weave: "tweed", trim: "mesh" },
    shape: { hem: STRAIGHT, width: BOXY },
    parts: {
      lapel: { leafCm: 4, pointCm: 1.2, open: "back" },
      pockets: { atCm: pairs(5.6, [13]), widthCm: 4.8, heightCm: 4.4, flapCm: 2 },
      buttons: { atCm: pairs(5.6, [12.4]), widthCm: 1.5, color: "#e9e2d8", onMm: 5.5 },
      ring: { atCm: [0, 5.5] },
      skirt: { lengthCm: 5.5, full: 2.2, color: "#f3efe8", lace: true },
    },
  },
  sleeveless: {
    menu: "조끼",
    label: "나시",
    templateType: "vest",
    material: { thicknessMm: 1.1, weave: "cotton", trim: "rib", stitch: { lines: 2 } },
    shape: { hem: STRAIGHT, width: FITTED, hemBand: 0.03 },
  },
  "reflective-vest": {
    menu: "조끼",
    label: "반사 조끼",
    templateType: "vest",
    material: { thicknessMm: 1.6, weave: "nylon", trim: "cotton" },
    shape: { hem: ROUND, width: BOXY, hemBand: 0.04 },
    parts: { ring: { atCm: [0, 5], leatherColor: "#3a3d40", metalColor: "#d5d7d8" } },
  },
  tee: {
    menu: "티셔츠·후드",
    label: "티셔츠",
    templateType: "tshirt",
    usual: { collar: 0.055, sleeve: 0.24 },
    material: { thicknessMm: 1.3, weave: "cotton", trim: "rib", stitch: { lines: 2 } },
    shape: { hem: STRAIGHT, width: FITTED },
  },
  sweatshirt: {
    menu: "티셔츠·후드",
    label: "맨투맨",
    templateType: "tshirt",
    usual: { collar: 0.075, sleeve: 0.4 },
    material: { thicknessMm: 2.6, weave: "cotton", trim: "rib", stitch: { lines: 2 } },
    shape: { hem: STRAIGHT, width: BOXY, hemBand: 0.1, cuff: 0.2 },
  },
  hoodie: {
    menu: "티셔츠·후드",
    label: "후드티",
    templateType: "tshirt",
    usual: { sleeve: 0.42 },
    material: { thicknessMm: 2.6, weave: "cotton", trim: "rib", stitch: { lines: 2 } },
    shape: { hem: STRAIGHT, width: BOXY, hemBand: 0.1, cuff: 0.2 },
    parts: {
      hood: { thickMm: 3, cordColor: "#f4f1ea" },
      pockets: { atCm: [[0, 17.5]], widthCm: 9.5, heightCm: 5.6 },
    },
  },
  knit: {
    menu: "티셔츠·후드",
    label: "니트",
    templateType: "tshirt",
    usual: { collar: 0.17, sleeve: 0.36 },
    material: { thicknessMm: 3.4, weave: "cable", trim: "rib" },
    shape: { hem: STRAIGHT, width: FITTED, hemBand: 0.11, cuff: 0.24 },
  },
  shirt: {
    menu: "티셔츠·후드",
    label: "셔츠",
    templateType: "tshirt",
    usual: { sleeve: 0.26 },
    material: { thicknessMm: 1.2, weave: "cotton" },
    shape: { hem: DEEP, width: FITTED },
    parts: {
      lapel: { leafCm: 3.4, pointCm: 1.3, open: "back" },
      buttons: { atCm: [5, 9, 13, 17, 21].map((y) => [0, y]), widthCm: 1, color: "#fbfaf5" },
    },
  },
  dress: {
    menu: "티셔츠·후드",
    label: "원피스",
    templateType: "tshirt",
    usual: { sleeve: 0.14 },
    material: { thicknessMm: 1.5, weave: "cotton" },
    shape: { hem: STRAIGHT, width: FITTED },
    parts: { lapel: { leafCm: 3.4, open: "back", color: "#fbf8f2" }, skirt: { lengthCm: 10, full: 1.9 } },
  },
  "cool-vest": {
    menu: "쿨소재",
    label: "쿨 조끼",
    templateType: "vest",
    material: { thicknessMm: 1.2, weave: "mesh", trim: "cotton" },
    shape: { hem: ROUND, width: FITTED, hemBand: 0.045 },
  },
};

/**
 * 종류의 기본값 위에 상품에 적힌 값을 덮는다. 종류가 없는 상품은 적힌 그대로 쓴다. 부품은 null로 적으면 뺀다.
 * 사이즈표에서 비었거나 null인 목 높이와 소매는 종류의 비율로 채운다. 0은 채우지 않고 그대로 둔다.
 * 소매 0은 소매가 없다는 뜻이다. 목 높이 0은 shape.collar가 없을 때만 목이 없다는 뜻이고, 있으면 tube.js가 0이어도 사진 비율로 목을 만든다.
 */
export function withKind(item) {
  const kind = KINDS[item.kind];
  if (!kind) return item;
  const { usual = {} } = kind,
    share = { collarCm: item.shape.collar ? 0 : usual.collar, sleeveCm: usual.sleeve }, // 사진에서 잰 목 높이가 있으면 그것을 쓴다
    sizes = item.sizes.map((size) => {
      const full = { ...size };
      for (const [name, times] of Object.entries(share))
        if (times && full[name] == null) full[name] = size.backCm * times;
      return full;
    });
  return {
    ...item,
    sizes,
    templateType: item.templateType ?? kind.templateType,
    material: { ...kind.material, ...item.material },
    shape: { ...kind.shape, ...item.shape },
    relief: item.relief === undefined ? kind.relief : item.relief,
    parts: { ...kind.parts, ...item.parts },
  };
}
