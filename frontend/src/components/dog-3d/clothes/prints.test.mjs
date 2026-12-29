// 무늬 그림을 다시 받지 않는지 본다.
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createPrints } from "./prints.js";

test("? 뒤만 다른 주소는 같은 그림이라 받아 둔 것을 쓰고, 못 받았으면 다음에 다시 받는다", async (t) => {
  const asked = [];
  let isDown = false;
  t.mock.method(THREE.TextureLoader.prototype, "loadAsync", async (url) => {
    asked.push(url);
    if (isDown) throw new Error("끊김");
    return new THREE.Texture();
  });
  const prints = createPrints(),
    first = await prints.cloth("https://s3/a.webp?signature=1");
  assert.ok((await prints.cloth("https://s3/a.webp?signature=2")) === first);
  assert.ok((await prints.cloth("https://s3/b.webp?signature=2")) !== first);
  assert.equal(asked.length, 2);
  isDown = true;
  await assert.rejects(prints.cloth("https://s3/c.webp?signature=3"));
  isDown = false;
  await prints.cloth("https://s3/c.webp?signature=4");
  assert.equal(asked.at(-1), "https://s3/c.webp?signature=4", "새 주소로 다시 받는다");
});
