// 실행: node --test src/entities/pet/customDog.test.mjs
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
const { hasCustomDog, prepareCustomDog, readPhotoEarly, startCustomDog, watchCustomDog } = await import("./customDog.ts");
const { photoKeyOf } = await import("./petModel.ts");

const PHOTO = "data:image/jpeg;base64,AAAA";
const dogOf = (imageUrl = PHOTO) => ({ petId: "kong", weightKg: 4.2, photoUrl: imageUrl, images: [{ angle: "front", imageUrl }] });
const saved = () => JSON.parse(localStorage.getItem("custom-dog:kong"));
const settle = () => new Promise((resolve) => setImmediate(resolve));
let calls;
let server;

/** 1초씩 기다리는 것을 건너뛴다. */
async function pass(times = 1) {
  for (let i = 0; i < times; i++) {
    for (let j = 0; j < 5; j++) await settle();
    mock.timers.tick(1_000);
  }
  for (let j = 0; j < 5; j++) await settle();
}

beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
  globalThis.window = new EventTarget();
  calls = [];
  server = { post: [202, { id: "abc" }], get: [[200, { status: "waiting" }], [200, { status: "working" }], [200, { status: "done" }]] };
  globalThis.fetch = async (url, { method = "GET", body } = {}) => {
    calls.push(`${method} ${url}`);
    const [status, data] = method === "POST" ? server.post : url.endsWith(".bin") ? [200, {}] : server.get.length > 1 ? server.get.shift() : server.get[0];
    if (body) server.sent = JSON.parse(body);
    return { ok: status < 300, status, json: async () => data, arrayBuffer: async () => new ArrayBuffer(8) };
  };
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
});

test("사진과 몸무게를 보내고, 다 되면 파일을 받아 둔 뒤 폴더 주소를 알린다", async () => {
  const ready = [];
  let waits = 0;
  watchCustomDog(dogOf(), (url) => ready.push(url), () => waits++);
  await pass(2);
  assert.ok(waits > 0);
  assert.deepEqual(server.sent, { images: [{ angle: "front", imageUrl: PHOTO }], weightKg: 4.2 });
  assert.deepEqual(ready, ["/api/dog-maker/dogs/abc/"]);
  assert.equal(calls.at(-1), "GET /api/dog-maker/dogs/abc/dog.bin");
  assert.deepEqual(saved(), { id: "abc", photoKey: photoKeyOf(dogOf().images) });
});

test("같은 사진으로 만든 것이 있으면 다시 보내지 않고, 사진이 바뀌면 새로 보낸다", async () => {
  server.get = [[200, { status: "done" }]];
  watchCustomDog(dogOf(), () => {});
  await pass();
  calls = [];
  assert.ok(hasCustomDog("kong", photoKeyOf(dogOf().images)));
  watchCustomDog(dogOf(), () => {}, () => assert.fail("만들어 둔 것이 있는데 비슷한 강아지를 보여줌"));
  await pass();
  assert.ok(!calls.some((call) => call.startsWith("POST")));
  watchCustomDog(dogOf("data:image/jpeg;base64,BBBB"), () => {});
  await pass();
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 1);
});

test("서버가 파일을 지웠으면(404) 한 번만 다시 맡긴다", async () => {
  localStorage.setItem("custom-dog:kong", JSON.stringify({ id: "old", photoKey: photoKeyOf(dogOf().images) }));
  server.get = [[404, {}]];
  watchCustomDog(dogOf(), () => assert.fail("없는 파일을 알림"));
  await pass(3);
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 1);
});

test("강아지가 안 보이는 사진은 다시 보내지 않는다", async () => {
  server.get = [[200, { status: "failed", failureReason: "no_dog" }]];
  watchCustomDog(dogOf(), () => assert.fail("못 만든 것을 알림"));
  await pass();
  calls = [];
  watchCustomDog(dogOf(), () => {});
  await pass();
  assert.deepEqual(calls, []);
});

test("서버가 꺼져 있으면 아무것도 알리지 않고, 다음에 다시 맡긴다", async () => {
  const warn = mock.method(console, "warn", () => {});
  server.post = [500, {}];
  watchCustomDog(dogOf(), () => assert.fail("못 만든 것을 알림"));
  await pass();
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(saved(), null);
  warn.mock.restore();
});

test("만드는 사이에 답이 몇 번 끊겨도 기다리고, 계속 끊기면 그만둔다", async () => {
  const ready = [];
  server.get = [[200, { status: "working" }], [500, {}], [500, {}], [200, { status: "working" }], [500, {}], [200, { status: "done" }]];
  watchCustomDog(dogOf(), (url) => ready.push(url));
  await pass(6);
  assert.deepEqual(ready, ["/api/dog-maker/dogs/abc/"]);

  const warn = mock.method(console, "warn", () => {});
  server.get = [[500, {}]];
  calls = [];
  watchCustomDog(dogOf(), () => assert.fail("못 받은 것을 알림"));
  await pass(20);
  assert.equal(calls.length, 15);
  assert.equal(warn.mock.callCount(), 1);
  warn.mock.restore();
});

test("등록하기 전에는 몸무게 없이 맡기고 번호를 적지 않는다", async () => {
  prepareCustomDog(dogOf().images);
  await pass();
  assert.deepEqual(server.sent, { images: [{ angle: "front", imageUrl: PHOTO }], weightKg: null });
  assert.equal(saved(), null);
});

test("사진을 고르면 한 장씩 먼저 보내고, 실패해도 조용히 넘어간다", async () => {
  readPhotoEarly(dogOf().images[0]);
  assert.deepEqual(calls, ["POST /api/dog-maker/photos"]);
  assert.deepEqual(server.sent, { angle: "front", imageUrl: PHOTO });
  globalThis.fetch = async () => {
    throw new TypeError("offline");
  };
  const warn = mock.method(console, "warn", () => {});
  readPhotoEarly(dogOf().images[0]);
  await settle();
  assert.equal(warn.mock.callCount(), 1);
  warn.mock.restore();
});

test("저장하자마자 맡기고, 화면을 열면 다시 보내지 않고 이어서 물어본다", async () => {
  await startCustomDog(dogOf());
  assert.equal(server.sent.weightKg, 4.2);
  assert.deepEqual(saved(), { id: "abc", photoKey: photoKeyOf(dogOf().images) });
  await startCustomDog(dogOf());
  const ready = [];
  watchCustomDog(dogOf(), (url) => ready.push(url));
  await pass(3);
  assert.deepEqual(ready, ["/api/dog-maker/dogs/abc/"]);
  assert.equal(calls.filter((call) => call.startsWith("POST")).length, 1);
});

test("저장할 때 서버가 꺼져 있으면 화면을 열 때 다시 맡긴다", async () => {
  const warn = mock.method(console, "warn", () => {});
  server.post = [503, {}];
  await startCustomDog(dogOf());
  assert.equal(saved(), null);
  server.post = [202, { id: "abc" }];
  watchCustomDog(dogOf(), () => {});
  await pass();
  assert.equal(saved().id, "abc");
  warn.mock.restore();
});

test("화면을 바로 닫으면 보내지 않는다", async () => {
  watchCustomDog(dogOf(), () => assert.fail("닫은 뒤에 알림"))();
  await pass();
  assert.deepEqual(calls, []);
});
