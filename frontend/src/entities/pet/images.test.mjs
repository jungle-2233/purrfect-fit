// 실행: node --test src/entities/pet/images.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { imagesOf, imageUrlOf, isFrontMissing, setImage } from "./images.ts";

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
