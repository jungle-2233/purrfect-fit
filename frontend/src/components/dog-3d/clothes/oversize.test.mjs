// 강아지보다 훨씬 큰 사이즈를 입혀도 천이 바닥에 깔리거나 얼굴을 덮지 않는지 본다.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withKind } from "./kinds.js";
import { readBody, tubeOf } from "./test-dogs.mjs";

const PUBLIC = new URL("../../../../public/", import.meta.url),
  read = (path) => JSON.parse(readFileSync(new URL(`${path}/item.json`, PUBLIC))),
  dress = withKind(read("dress-test/kind-dress")),
  skirted = { ...dress, parts: { ...dress.parts, skirt: { ...dress.parts.skirt, share: 0.6 } } }, // 등 길이의 60%가 치마인 한복
  CLOTHES = {
    "치마가 긴 한복": skirted,
    후드티: read("dress-test/kind-hoodie"),
    "패딩 조끼": read("dress-test/kind-padding-vest"),
    "목이 긴 올인원": read("product-clothes/fleece-allinone-beige"),
  },
  TIMES = 1.9, // 옷의 가슴둘레가 강아지의 몇 배인지
  CLEAR = 0.02, // 몸을 감싼 천과 바닥 사이에 남는 높이(m). 보통 크기 강아지의 값이고 몸집에 비례한다
  FACE = 0.075; // 머리뼈가 시작되는 자리에서 이보다(m) 높으면 천이 눈과 귀를 가린다

/** 사이즈표의 가장 큰 사이즈를 가슴둘레가 chestCm가 되게 통째로 키운다 */
function graded(size, chestCm) {
  const times = chestCm / size.chestCm;
  return Object.fromEntries(Object.entries(size).map(([key, v]) => [key, typeof v === "number" ? v * times : v]));
}

for (const id of ["curly-white", "chihuahua", "shiba"]) {
  const body = readBody(id),
    dressed = (raw) => {
      const size = graded(raw.sizes.at(-1), body.fit.measured.chestCm * TIMES),
        item = withKind({ ...raw, sizes: [size] });
      return tubeOf(body, item, item.sizes[0]).parts;
    };
  for (const [name, raw] of Object.entries(CLOTHES))
    test(`${id}: 가슴이 ${TIMES}배인 ${name}의 천이 바닥에 깔리지 않는다`, () => {
      const cloth = dressed(raw).filter(({ twins }) => twins?.length === 2); // 몸통을 한 바퀴 두르는 조각
      assert.ok(cloth.length);
      let low = Infinity;
      for (const { pos } of cloth) for (let i = 1; i < pos.length; i += 3) low = Math.min(low, pos[i]);
      assert.ok(low > CLEAR * body.scale, `바닥에서 ${(low * 100).toFixed(1)}cm`);
    });
  test(`${id}: 큰 올인원의 긴 목이 얼굴을 덮지 않는다`, () => {
    const collar = dressed(CLOTHES["목이 긴 올인원"]).filter(({ twins }) => twins?.length === 2).at(-1),
      head = body.at(body.dog.meta.bones.find(({ name }) => name === "head").at)[1];
    let top = -Infinity;
    for (let i = 1; i < collar.pos.length; i += 3) top = Math.max(top, collar.pos[i]);
    assert.ok(top < head + FACE * body.scale, `머리뼈에서 ${((top - head) * 100).toFixed(1)}cm`);
  });
}
