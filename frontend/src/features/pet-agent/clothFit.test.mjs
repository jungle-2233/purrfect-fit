// 실행: node --test src/features/pet-agent/clothFit.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { noteFit, pickSize, startSize } = await import("./clothFit.ts");

const item = (name) =>
  JSON.parse(readFileSync(new URL(`../../../public/dress-test/likalika-${name}/item.json`, import.meta.url)));
const knit = item("1428-cream");
const vest = item("1429-blue"); // 끈으로 조이는 옷
const tshirt = item("1531-orange");
const dots = item("1650-cream");
const poncho = item("1651-beige");
const dog = (neckCm, chestCm, backCm) => ({ neckCm, chestCm, backCm, weightKg: null });
const kong = dog(null, 38, 27);
const shihTzu = dog(30, 43, 30);

test("콩이에게 맞는 가장 작은 사이즈를 고른다", () => {
  assert.deepEqual(pickSize(vest, kong), { sizeLabel: "SM", fits: true });
  assert.deepEqual(pickSize(knit, kong), { sizeLabel: "M", fits: true });
  assert.deepEqual(pickSize(tshirt, kong), { sizeLabel: "L", fits: true });
  assert.deepEqual(pickSize(poncho, kong), { sizeLabel: "L", fits: true });
});

test("맞는 사이즈가 없으면 가장 덜 벗어난 사이즈와 이유를 알려 준다", () => {
  const note = noteFit(dots, "SM", kong);
  assert.deepEqual(note.pick, { sizeLabel: "SM", fits: false });
  assert.match(note.slack, /^가슴 6cm 여유/);
  assert.match(note.reasons[0], /딱 맞는 사이즈가 없어요.*가슴이 6cm 남아요/);
});

test("목도 함께 비교하고, 조이는 옷은 목이 커도 맞는다", () => {
  assert.deepEqual(pickSize(dots, shihTzu), { sizeLabel: "M", fits: true });
  assert.deepEqual(pickSize(vest, shihTzu), { sizeLabel: "M", fits: true });
  const plain = { ...vest, material: { ...vest.material, adjustable: false } };
  assert.equal(pickSize(plain, shihTzu).fits, false);
});

test("등 길이는 여유만 보여 주고 추천에는 쓰지 않는다", () => {
  assert.deepEqual(pickSize(knit, dog(26, 38, 60)), { sizeLabel: "M", fits: true });
  assert.match(noteFit(knit, "M", dog(26, 38, 60)).slack, /등 35\.5cm 작아요/);
});

test("고른 사이즈의 여유를 한 줄로 보여 준다", () => {
  assert.equal(noteFit(knit, "L", dog(31.5, 41, null)).slack, "가슴 3cm 여유 · 목 2cm 작아요");
  assert.equal(noteFit(knit, "M", dog(26, 38, null)).slack, "가슴 딱 맞아요 · 목 딱 맞아요");
});

test("모르는 치수는 지어내지 않고 알려 준다", () => {
  assert.deepEqual(noteFit(knit, "M", kong).reasons, ["목둘레를 몰라 가슴만 비교했어요"]);
  assert.deepEqual(noteFit(poncho, "L", kong).reasons, ["목둘레를 몰라 등 길이만 비교했어요"]);
  const noChest = noteFit(knit, "M", dog(26, null, 25));
  assert.equal(noChest.pick, null);
  assert.deepEqual(noChest.reasons, ["가슴둘레를 몰라 추천하지 못해요"]);
  assert.equal(noteFit(poncho, "L", dog(null, 38, null)).pick, null);
  assert.deepEqual(noteFit(knit, "M", shihTzu).reasons.filter((reason) => reason.includes("몰라")), []);
});

test("처음에는 치수에 가까운 사이즈를, 치수를 모르면 M을 입힌다", () => {
  assert.equal(startSize(vest, kong), "SM");
  assert.equal(startSize(knit, null), "M");
  assert.equal(startSize({ ...knit, material: undefined }, kong), "M");
  assert.equal(startSize({ ...knit, sizes: knit.sizes.filter(({ sizeLabel }) => sizeLabel !== "M") }, null), knit.sizes[0].sizeLabel);
});
