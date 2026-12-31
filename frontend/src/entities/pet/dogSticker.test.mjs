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
const { watchDogSticker } = await import("./dogSticker.ts");
const fetchDogSticker = (images) => new Promise((resolve) => watchDogSticker(images, resolve));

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

test("바쁘다고 하면(503) 기다렸다가 다시 부탁하고, 아무도 안 기다리면 그만둔다", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const pass = async (seconds) => {
    for (let i = 0; i < seconds; i++) {
      for (let j = 0; j < 5; j++) await settle();
      mock.timers.tick(1_000);
    }
    for (let j = 0; j < 5; j++) await settle();
  };
  status = 503;
  const pictures = [];
  const stop = watchDogSticker([photo("front", "CCCC")], (picture) => pictures.push(picture));
  await pass(16);
  assert.equal(sent.length, 3); // 0, 5, 15초
  assert.deepEqual(pictures, [], "바쁜 동안에는 못 만들었다고 알리지 않는다");
  status = 200;
  await pass(20);
  assert.deepEqual(pictures, ["data:image/webp;base64,AQID"]);
  stop();

  status = 503;
  sent = [];
  watchDogSticker([photo("front", "DDDD")], () => assert.fail("그만 기다린 화면에 알림"))();
  await pass(60);
  assert.equal(sent.length, 1);
  mock.timers.reset();
});
