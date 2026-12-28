// 실행: node --test src/lib/photo.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { blobToDataUrl, checkPhoto, dataUrlToBlob, fitSize } from "./photo.ts";

const MB = 1024 * 1024;

test("15MB까지 받고 다른 형식은 받지 않는다", () => {
  assert.equal(checkPhoto({ type: "image/jpeg", size: 15 * MB }), null);
  assert.match(checkPhoto({ type: "image/jpeg", size: 15 * MB + 1 }), /15MB/);
  assert.match(checkPhoto({ type: "image/heic", size: MB }), /JPG, PNG, WEBP/);
});

test("형식이 빈 값이면 바로 막지 않지만 용량은 그대로 제한한다", () => {
  assert.equal(checkPhoto({ type: "", size: MB }), null);
  assert.match(checkPhoto({ type: "", size: 15 * MB + 1 }), /15MB/);
});

test("긴 쪽만 1280px로 줄이고 작은 사진은 그대로 둔다", () => {
  assert.deepEqual(fitSize(4032, 3024), { width: 1280, height: 960 });
  assert.deepEqual(fitSize(3024, 4032), { width: 960, height: 1280 });
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600 });
});

test("data URL과 파일을 오가도 내용과 형식이 그대로다", async () => {
  const bytes = Uint8Array.from({ length: 20_000 }, (_, k) => k % 256);
  const dataUrl = await blobToDataUrl(new Blob([bytes], { type: "image/png" }));
  assert.ok(dataUrl.startsWith("data:image/png;base64,"));
  const blob = dataUrlToBlob(dataUrl);
  assert.equal(blob.type, "image/png");
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), bytes);
});
