// 실행: node --test src/entities/pet/images.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { imagesOf, imageUrlOf, isFrontMissing, setImage } from "./images.ts";

// node는 확장자가 없는 주소를 몰라서 붙여 준다.
registerHooks({ resolve: (name, context, next) => next(name === "./images" ? "./images.ts" : name, context) });
const { fetchDogProfile, isStorageFull, saveDogProfile } = await import("./api.ts");

const front = { angle: "front", imageUrl: "data:front" };
const left = { angle: "left", imageUrl: "data:left" };

test("한 방향에는 사진이 한 장만 있다", () => {
  const changed = setImage([front, left], "front", "data:new");
  assert.equal(changed.length, 2);
  assert.equal(imageUrlOf(changed, "front"), "data:new");
  assert.deepEqual(setImage([front, left], "front", null), [left]);
});

test("사진이 있는데 정면이 없을 때만 정면이 필요하다", () => {
  assert.equal(isFrontMissing([]), false);
  assert.equal(isFrontMissing([front]), false);
  assert.equal(isFrontMissing([left]), true);
});

test("예전 photoUrl만 있으면 정면으로 본다", () => {
  assert.deepEqual(imagesOf({ images: [], photoUrl: "data:old" }), [{ angle: "front", imageUrl: "data:old" }]);
  assert.deepEqual(imagesOf({ images: [front], photoUrl: "data:front" }), [front]);
  assert.deepEqual(imagesOf({ images: [], photoUrl: null }), []);
});

test("images가 없는 예전 프로필은 빈 목록으로 읽는다", async () => {
  globalThis.localStorage = { getItem: () => JSON.stringify({ name: "콩이", photoUrl: "data:old" }) };
  assert.deepEqual(await fetchDogProfile(), { name: "콩이", photoUrl: "data:old", images: [] });
  delete globalThis.localStorage;
});

test("정면 사진은 한 번만 저장하고, 읽을 때 photoUrl을 다시 채운다", async () => {
  let stored = null;
  globalThis.localStorage = { getItem: () => stored, setItem: (_, value) => (stored = value) };
  globalThis.window = new EventTarget();

  await saveDogProfile({ name: "콩이", photoUrl: "data:front", images: [front, left] });
  assert.equal(stored.split("data:front").length - 1, 1);
  assert.deepEqual(await fetchDogProfile(), { name: "콩이", photoUrl: "data:front", images: [front, left] });

  // images에 정면이 없는 예전 사진은 photoUrl에 그대로 남는다
  await saveDogProfile({ name: "콩이", photoUrl: "data:old", images: [] });
  assert.equal((await fetchDogProfile()).photoUrl, "data:old");

  delete globalThis.localStorage;
  delete globalThis.window;
});

test("저장 공간이 모자란 것과 다른 실패를 구분한다", () => {
  assert.equal(isStorageFull(new DOMException("", "QuotaExceededError")), true);
  assert.equal(isStorageFull(new Error("다른 문제")), false);
});
