// 서버의 답이 저장을 거쳐 3D에 칠해지기까지, 흰 털의 비율(whiteShare)이 빠지지 않는지 본다.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { applyLook, lookUniforms } from "../../../components/dog-3d/animated/look.js";
import { readTones } from "../../../components/dog-3d/animated/tones.js";
import { readDog } from "../../../components/dog-3d/clothes/test-dogs.mjs";

// node는 확장자 없는 주소를 몰라서 .ts를 붙여 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { syncPetModel } = await import("../../../entities/pet/petModel.ts");
const { toStageLook } = await import("./stageLook.ts");

const [WHITE, BROWN] = ["#f6f1ed", "#c49873"];
const NONE = { back: null, belly: null, chest: null, muzzle: null, tail: null, ears: null };
/** 사진 색을 넣는 한 색 3D와, 그 3D를 고르게 하는 묶음과 털 길이 */
const PICKS = {
  "curly-white": ["maltipoo", "short"],
  "maltipoo-wavy": ["maltipoo", "long"],
  "pomeranian-trim": ["pomeranian", "short"],
  "chihuahua-long": ["chihuahua", "long"],
};

let photo = 0;
/** 서버가 이렇게 답했을 때 저장되는 3D 정보 */
async function saveAnswer([kind, coat], share, white = WHITE) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
  globalThis.window = new EventTarget();
  const colors = { ...NONE, base: BROWN, head: BROWN, legs: "#6b4420", white };
  const look = { version: 2, ears: { shape: null, length: null }, colors, ...share, curl: null, furLength: null, ratios: {} };
  const body = JSON.stringify({ look, kind, coat, isSimilar: false });
  globalThis.fetch = async () => new Response(body, { status: 200 });
  await syncPetModel("kong", [{ angle: "front", imageUrl: `data:image/jpeg;base64,${photo++}` }]);
  return JSON.parse(store.get("pet-model:kong"));
}
/** 셰이더에 들어가는 부위별 색. 넷째 값이 0이면 3D의 원래 색이다. */
function paint(look, baseModel) {
  const U = lookUniforms();
  applyLook(U, look, null, readTones(readDog(baseModel).a.col));
  return U.uTint.value.map((v) => v.toArray());
}
const allOver = (hex, baseModel) => paint({ version: 2, colors: { base: hex } }, baseModel);

for (const [baseModel, pick] of Object.entries(PICKS)) {
  const show = async (share, white) => {
    const saved = await saveAnswer(pick, share, white);
    assert.equal(saved.baseModel, baseModel);
    return paint(toStageLook(baseModel, saved.look), baseModel);
  };
  test(`${baseModel}: 흰 털이 넓으면 온몸이 흰색이다`, async () => {
    assert.deepEqual(await show({ whiteShare: 0.7 }), allOver(WHITE, baseModel));
  });
  test(`${baseModel}: 갈색이 넓으면 갈색이다`, async () => {
    const parts = await show({ whiteShare: 0.3 });
    assert.deepEqual(parts[0], allOver(BROWN, baseModel)[0]);
    assert.equal(parts[4][3], 1, "다리 색도 쓴다");
  });
  test(`${baseModel}: 흰 털이 넓은데 그 색을 못 읽었으면 3D의 원래 색이다`, async () => {
    assert.ok((await show({ whiteShare: 0.7 }, null)).every((part) => part[3] === 0));
  });
  test(`${baseModel}: 비율 없이 이미 저장된 값은 전처럼 갈색이다`, async () => {
    assert.deepEqual(await show({}), await show({ whiteShare: 0.3 }));
  });
}
