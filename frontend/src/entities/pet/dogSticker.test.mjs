// 실행: node --test src/entities/pet/dogSticker.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach, mock } from "node:test";

// node는 "@/" 주소와 확장자가 없는 주소를 몰라서 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { fetchDogSticker } = await import("./dogSticker.ts");

const photo = (angle, data = "AAAA") => ({ angle, imageUrl: `data:image/jpeg;base64,${data}` });
let sent;
let status;

beforeEach(() => {
  sent = [];
  status = 200;
  globalThis.fetch = async (url, { body }) => {
    sent.push({ url, ...JSON.parse(body) });
    return new Response(status === 200 ? new Uint8Array([1, 2, 3]) : "{}", { status, headers: { "Content-Type": "image/webp" } });
  };
});

test("정면과 옆 사진만 보내고, 같은 사진은 한 번만 받는다", async () => {
  const images = [photo("front"), photo("left"), photo("back"), photo("belly")];
  assert.equal(await fetchDogSticker(images), "data:image/webp;base64,AQID");
  assert.equal(await fetchDogSticker(images), "data:image/webp;base64,AQID");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "/api/dog-maker/sticker");
  assert.deepEqual(sent[0].images, [photo("front"), photo("left")]);
});

test("못 만들면 null이고, 다음에 다시 해 본다", async () => {
  const warn = mock.method(console, "warn", () => {});
  status = 422;
  assert.equal(await fetchDogSticker([photo("front", "BBBB")]), null);
  status = 200;
  assert.equal(await fetchDogSticker([photo("front", "BBBB")]), "data:image/webp;base64,AQID");
  assert.equal(warn.mock.callCount(), 1);
  warn.mock.restore();
});

test("쓸 사진이 없으면 묻지 않는다", async () => {
  assert.equal(await fetchDogSticker([photo("belly")]), null);
  assert.deepEqual(sent, []);
});
