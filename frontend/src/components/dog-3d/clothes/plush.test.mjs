// 날개, 방울, 가방처럼 튀어나온 조각과 머리에 쓴 모자, 지퍼, 레이스가 몸이 다른 강아지에서도 제자리에 붙는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { makeClothGrid } from "./cloth-grid.js";
import { withKind } from "./kinds.js";
import { facing, pack } from "./pack.js";
import { DOGS, readBody, tubeOf } from "./test-dogs.mjs";

const PUBLIC = new URL("../../../../public/dress-test/", import.meta.url);
const VEST = withKind(JSON.parse(readFileSync(new URL("likalika-1650-cream/item.json", PUBLIC))));
const SQUARE = [[-2, -2], [2, -2], [2, 2], [-2, 2]];
/** 등에 붙인 조각: 얹은 가방, 선 날개, 방울. 테두리는 붙은 자리에서 잰 cm */
const PLUSH = [
  { at: [0, 0.6], outline: SQUARE, thickMm: 20, color: "#804020" },
  { at: [0, 0.3], outline: [[0, -1], [4, -2], [4, 2], [0, 1]], thickMm: 8, standDeg: 60, color: "#ffffff" },
  { at: [-0.1, 0.8], ballCm: 2, stalkCm: 0.5, color: "#c03020" },
];
const HOOD = {
  thickMm: 3,
  worn: true,
  color: "#808080",
  ears: { shape: "round", sizeCm: 5 },
  plush: [{ at: [0, 0.5], outline: [[0, -1], [-3, -1.5], [-3, 1.5], [0, 1]], thickMm: 8, standDeg: 85, color: "#f0c040" }],
};
const SOME = DOGS.filter((_, k) => k % 4 === 0); // 계산이 길어 강아지를 띄엄띄엄 고른다

const fitting = ({ sizes }, { fit }) => sizes.find(({ chestCm }) => chestCm >= fit.measured.chestCm) ?? sizes.at(-1);
const dress = (body, parts) => tubeOf(body, { ...VEST, parts }, fitting(VEST, body));
/** 부품을 뺀 옷에는 없는 조각들 */
const added = (made, plain) => {
  const old = new Set(plain.parts.map(({ pos }) => pos.slice(0, 9).join()));
  return made.parts.filter(({ pos }) => !old.has(pos.slice(0, 9).join()));
};
const spots = ({ pos }) => Array.from({ length: pos.length / 3 }, (_, v) => pos.slice(v * 3, v * 3 + 3));
const minus = (a, b) => a.map((v, k) => v - b[k]);
const dot = (a, b) => a.reduce((sum, v, k) => sum + v * b[k], 0);
const middleOf = (points) => [0, 1, 2].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);

/** 부푼 조각의 겉이 바깥을 보는 몫. 뒤집혀 있으면 안감 색으로 보인다 */
function outward(body, part) {
  const nor = facing(part.pos, pack(body, [part]).index, [part]),
    all = spots(part),
    middle = middleOf(all),
    out = all.filter((p, v) => dot(minus(p, middle), nor.slice(v * 3, v * 3 + 3)) > 0);
  return out.length / all.length;
}

for (const id of SOME)
  test(`${id}: 솜 조각이 옷 위에 붙고 겉이 바깥을 본다`, () => {
    const body = readBody(id),
      plain = dress(body, {}),
      made = added(dress(body, { plush: PLUSH }), plain);
    assert.equal(made.length, PLUSH.length);
    const cloth = pack(body, plain.parts),
      grid = makeClothGrid(cloth, new Float32Array(cloth.pos.length / 3)),
      [bag, wing, ball] = made;
    for (const part of made) {
      assert.ok(part.pos.every(Number.isFinite));
      assert.ok(outward(body, part) > 0.8, `겉이 ${outward(body, part).toFixed(2)}`);
      assert.ok(spots(part).some((p) => grid.cross(...p, p[0], p[1] - 0.03, p[2]) >= 0), "옷에서 떠 있다");
    }
    const long = (part, k) => Math.max(...spots(part).map((p) => p[k])) - Math.min(...spots(part).map((p) => p[k]));
    assert.ok(long(wing, 1) > 0.02 * body.scale, `날개가 안 섰다(${long(wing, 1).toFixed(3)}m)`);
    // 방울은 어느 쪽에서 봐도 둥글고, 네모 가방은 방울보다 크다
    const [wide, high, deep] = [0, 1, 2].map((k) => long(ball, k));
    assert.ok(Math.min(wide, high, deep) > 0.6 * Math.max(wide, high, deep), `방울이 ${[wide, high, deep]}`);
    assert.ok(long(bag, 0) > wide && long(bag, 2) > deep, `가방이 ${[0, 1, 2].map((k) => long(bag, k))}`);
  });

for (const id of SOME)
  test(`${id}: 쓴 모자가 머리를 감싸고 얼굴은 내놓는다`, () => {
    const body = readBody(id),
      made = dress(body, { hood: HOOD }),
      worn = made.parts.filter(({ still }) => still),
      cloth = pack(body, worn),
      grid = makeClothGrid(cloth, new Float32Array(cloth.pos.length / 3)),
      { bones } = body.dog.meta,
      head = body.at(bones.find(({ name }) => name === "head").at),
      hidden = (p) => grid.cross(...head, ...p.map((v, k) => head[k] + (v - head[k]) * 4)) >= 0;
    assert.equal(worn.length, 4, "모자, 두 귀, 뿔");
    assert.ok(made.body.hooded);
    for (const part of worn) assert.ok(part.pos.every(Number.isFinite));
    assert.ok(hidden(body.at([0, 0.39, 0.15])), "정수리가 나왔다");
    assert.ok(hidden(body.at([0.05, 0.35, 0.15])) && hidden(body.at([-0.05, 0.35, 0.15])), "옆머리가 나왔다");
    assert.ok(!hidden(body.at([0.026, 0.333, 0.234])) && !hidden(body.at([0, 0.3, 0.3])), "얼굴이 가려졌다");
    // 모자에 단 것은 모두 머리뼈만 따라간다
    const bone = bones.findIndex(({ name }) => name === "head");
    for (const { binds } of worn.slice(1)) assert.ok(binds.every(([own]) => own.length === 1 && own[0][1] === bone));
    // 뿔이 모자 밖으로 선다
    assert.ok(outward(body, worn[1]) > 0.8);
  });

test("지퍼는 사진에서 잰 처음과 끝 사이에만 있고 손잡이는 적은 쪽에 있다", () => {
  const body = readBody("maltese"),
    plain = dress(body, {}),
    zipper = { fromShare: 0.2, toShare: 0.8, pullColor: "#ffffff" },
    [neck, hem] = ["neck", "hem"].map((pullAt) => added(dress(body, { zipper: { ...zipper, pullAt } }), plain)),
    deep = (part) => middleOf(spots(part))[2]; // 목 쪽일수록 크다
  const [tape] = neck,
    ends = [tape, neck.at(-1), hem.at(-2)].map(deep);
  assert.ok(ends[1] > ends[0], "손잡이가 목 쪽에 없다");
  assert.ok(ends[2] < ends[0], "손잡이가 밑단 쪽에 없다");
});

test("등 길이의 몫으로 적은 배 쪽 단추는 헐렁한 옷에서도 붙는다", () => {
  const body = readBody("maltese"),
    buttons = { on: "belly", atShare: [[0, 0.2], [0, 0.5]], widthCm: 1.4, color: "#ffffff" },
    big = VEST.sizes.at(-1);
  assert.ok(added(tubeOf(body, { ...VEST, parts: { buttons } }, big), tubeOf(body, { ...VEST, parts: {} }, big)).length > 0);
});

test("레이스는 목과 밑단을 한 바퀴 돈다", () => {
  const body = readBody("maltese"),
    lace = added(dress(body, { frill: { edges: ["neck", "hem"], lengthCm: 1.5, color: "#ffffff" } }), dress(body, {}));
  assert.equal(lace.length, 2);
  for (const part of lace) {
    const row = spots(part).slice(0, part.cols);
    assert.ok(Math.hypot(...minus(row[0], row.at(-1))) < 0.004, "처음과 끝이 안 만난다");
  }
});
