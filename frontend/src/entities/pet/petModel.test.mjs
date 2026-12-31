// 실행: node --test src/entities/pet/petModel.test.mjs
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import test, { beforeEach, mock } from "node:test";

// node는 "@/" 주소와 확장자가 없는 주소를 몰라서 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { COAT_MODELS, modelUrlOf } = await import("./coatModels.ts");

const PUBLIC = new URL("../../../public", import.meta.url);
const A = [{ angle: "front", imageUrl: "data:image/jpeg;base64,AAAA" }];
const B = [{ angle: "front", imageUrl: "data:image/jpeg;base64,BBBB" }];
const answer = (kind, coat = "short", extra = {}) => ({
  look: { version: 2, furLength: null, colors: { base: "#aabbcc" } },
  kind,
  coat,
  isSimilar: false,
  ...extra,
});

const [KONG, BORI] = ["kong", "bori"];
const saved = (petId = KONG) => JSON.parse(localStorage.getItem(`pet-model:${petId}`));
let calls;
/** 새로고침: 저장된 값은 남고, 기억하던 요청은 사라진다. */
const reload = () => import(`./petModel.ts?${Math.random()}`);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
    get length() {
      return store.size;
    },
  };
  globalThis.window = new EventTarget();
  calls = [];
  // 답은 시험이 원할 때 준다.
  globalThis.fetch = (url, { body }) =>
    new Promise((resolve, reject) => {
      const reply = (status, data) => resolve({ ok: status === 200, status, json: async () => data });
      calls.push({ url, images: JSON.parse(body).images, reply, reject });
    });
});

test("털 길이 표: 모든 묶음에 세 길이가 있고, 3D 파일이 있고, 배율이 허용 범위 안이다", () => {
  assert.equal(Object.keys(COAT_MODELS).length, 8);
  for (const [kind, coats] of Object.entries(COAT_MODELS)) {
    assert.deepEqual(Object.keys(coats), ["short", "medium", "long"], kind);
    for (const { baseModel, furLength } of Object.values(coats)) {
      assert.ok(existsSync(new URL(`.${modelUrlOf(baseModel)}dog.bin`, `${PUBLIC}/`)), baseModel);
      assert.ok(furLength >= 0.2 && furLength <= 1.3, `${kind} ${furLength}`);
    }
    // 길이를 늘리면 털도 길어진다. 짧은 3D와 긴 3D는 배율끼리 견줄 수 없다.
    assert.ok(coats.medium.baseModel !== coats.short.baseModel || coats.medium.furLength > coats.short.furLength);
    assert.ok(coats.long.furLength > coats.medium.furLength);
  }
});

test("고른 묶음과 털 길이로 3D를 정해 저장한다", async () => {
  const { syncPetModel } = await reload();
  const done = syncPetModel(KONG, A);
  assert.equal(saved().status, "processing");
  assert.deepEqual(calls[0].images, A);
  calls[0].reply(200, answer("maltese", "medium", { isSimilar: true }));
  await done;
  const model = saved();
  assert.equal(model.status, "ready");
  assert.equal(model.baseModel, "maltese");
  assert.equal(model.look.furLength, 0.65);
  assert.deepEqual(model.look.coat, { length: "medium", pickedBy: "ai" });
  assert.equal(model.look.isSimilar, true);
  assert.ok(!JSON.stringify(model).includes("base64"), "사진은 다시 저장하지 않는다");
});

test("다시 만드는 동안과 실패했을 때 이전 값이 남는다", async () => {
  const { syncPetModel, retryPetModel } = await reload();
  const first = syncPetModel(KONG, A);
  calls[0].reply(200, answer("shiba"));
  await first;
  const second = syncPetModel(KONG, B);
  assert.deepEqual([saved().status, saved().baseModel, saved().look.kind], ["processing", "shiba", "shiba"]);
  calls[1].reply(422, { failureReason: "no_dog" });
  await second;
  assert.deepEqual([saved().status, saved().baseModel, saved().failureReason], ["failed", "shiba", "no_dog"]);

  const third = retryPetModel(KONG, B);
  assert.equal(calls.length, 3);
  calls[2].reply(200, answer("pug"));
  await third;
  assert.deepEqual([saved().status, saved().baseModel, saved().failureReason], ["ready", "pug", null]);
});

test("서버가 꺼져 있으면 실패로 남는다", async () => {
  const { syncPetModel } = await reload();
  const off = syncPetModel(KONG, A);
  calls[0].reject(new TypeError("fetch failed"));
  await off;
  assert.deepEqual([saved().status, saved().failureReason, saved().baseModel], ["failed", "unavailable", null]);
});

test("서버가 바쁘거나(503) 답이 늦으면 실패로 남기지 않고 다시 부탁한다", async () => {
  const { syncPetModel } = await reload();
  mock.timers.enable({ apis: ["setTimeout"] });
  const pass = async (ms) => {
    for (let i = 0; i < 9; i++) await new Promise((resolve) => setImmediate(resolve));
    mock.timers.tick(ms);
    for (let i = 0; i < 9; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  const done = syncPetModel(KONG, A);
  calls[0].reply(503, { failureReason: "busy" });
  await pass(4_000);
  assert.deepEqual([calls.length, saved().status], [1, "processing"]);
  await pass(1_000);
  calls[1].reject(new DOMException("늦음", "TimeoutError"));
  await pass(10_000);
  assert.deepEqual([calls.length, saved().status], [3, "processing"]);
  calls[2].reply(200, answer("pug"));
  await done;
  assert.deepEqual([saved().status, saved().baseModel], ["ready", "pug"]);

  void syncPetModel(KONG, B);
  calls[3].reply(503, { failureReason: "busy" });
  await pass(0);
  void syncPetModel(KONG, A); // 사진을 바꿨으면 전 사진은 다시 보내지 않는다
  await pass(60_000);
  assert.equal(calls.length, 5);
  mock.timers.reset();
});

test("사진이 그대로면 다시 만들지 않는다", async () => {
  const { syncPetModel, changeCoat } = await reload();
  const done = syncPetModel(KONG, A);
  calls[0].reply(200, answer("pomeranian", "long"));
  await done;
  await changeCoat(KONG, "short");
  await syncPetModel(KONG, [...A]);
  assert.equal(calls.length, 1);
  assert.equal(saved().look.coat.pickedBy, "user");
});

test("사진을 연달아 바꾸면 마지막 사진의 결과만 남는다", async () => {
  const { syncPetModel } = await reload();
  const first = syncPetModel(KONG, A);
  const second = syncPetModel(KONG, B);
  calls[1].reply(200, answer("pug"));
  await second;
  calls[0].reply(200, answer("shiba"));
  await first;
  assert.equal(saved().baseModel, "pug");
});

test("만드는 중에 새로고침하면 저장된 사진으로 다시 시작한다", async () => {
  void (await reload()).syncPetModel(KONG, A);
  assert.equal(saved().status, "processing");
  const { syncPetModel } = await reload();
  const again = syncPetModel(KONG, A);
  assert.equal(calls.length, 2);
  calls[1].reply(200, answer("shiba"));
  await again;
  assert.equal(saved().status, "ready");
});

test("새로고침하면서 끊긴 요청은 실패로 남기지 않는다", async () => {
  const { syncPetModel } = await reload();
  void syncPetModel(KONG, A);
  calls[0].reject(new TypeError("Failed to fetch"));
  // 떠나는 페이지는 여기까지만 실행된다.
  await settle();
  assert.equal(saved().status, "processing");
});

test("다른 탭에서 바꾼 3D 정보도 알려 주고, 그만 듣기로 하면 둘 다 멈춘다", async () => {
  const { onPetModelChange, syncPetModel } = await reload();
  const fromOtherTab = (key) => window.dispatchEvent(Object.assign(new Event("storage"), { key }));
  let heard = 0;
  const stop = onPetModelChange(KONG, () => heard++);
  fromOtherTab("pet-model:kong");
  fromOtherTab(null);
  assert.equal(heard, 2);
  fromOtherTab("dog-profile");
  assert.equal(heard, 2, "다른 값이 바뀐 것은 무시한다");
  void syncPetModel(KONG, A);
  assert.equal(heard, 3, "이 탭에서 바꾼 것");
  fromOtherTab("pet-model:bori");
  void syncPetModel(BORI, A);
  assert.equal(heard, 3, "다른 강아지가 바뀐 것은 무시한다");
  stop();
  fromOtherTab("pet-model:kong");
  await syncPetModel(KONG, []);
  assert.equal(heard, 3);
});

test("온보딩에서 미리 만든 결과는 저장할 때 이어서 쓴다", async () => {
  const { prepareModel, syncPetModel } = await reload();
  prepareModel(A);
  assert.equal(localStorage.length, 0, "등록하기 전에는 기록하지 않는다");
  const done = syncPetModel(KONG, A);
  calls[0].reply(200, answer("chihuahua", "long"));
  await done;
  assert.equal(calls.length, 1);
  assert.equal(saved().baseModel, "chihuahua-long");
});

test("미리 만들다 실패했으면 저장할 때 다시 해 본다", async () => {
  const { prepareModel, syncPetModel } = await reload();
  prepareModel(A);
  calls[0].reject(new TypeError("fetch failed"));
  await new Promise((resolve) => setTimeout(resolve, 400));
  void syncPetModel(KONG, A);
  assert.equal(calls.length, 2);
});

test("털 길이를 바꾸면 사진을 다시 읽지 않고 표로 바꾼다. 사진이 바뀌면 다시 고른다", async () => {
  const { syncPetModel, changeCoat } = await reload();
  const done = syncPetModel(KONG, A);
  calls[0].reply(200, answer("shih-tzu", "long"));
  await done;
  await changeCoat(KONG, "short");
  assert.deepEqual([saved().baseModel, saved().look.furLength], ["shih-tzu-trim", 1]);
  assert.deepEqual(saved().look.coat, { length: "short", pickedBy: "user" });
  assert.equal(calls.length, 1);
  const next = syncPetModel(KONG, B);
  calls[1].reply(200, answer("shih-tzu", "long"));
  await next;
  assert.deepEqual(saved().look.coat, { length: "long", pickedBy: "ai" });
});

test("사진을 모두 지우면 3D 정보도 지우고, 늦게 온 답은 버린다", async () => {
  const { syncPetModel } = await reload();
  const done = syncPetModel(KONG, A);
  await syncPetModel(KONG, []);
  assert.equal(saved(), null);
  calls[0].reply(200, answer("shiba"));
  await done;
  assert.equal(saved(), null);
});

test("두 강아지의 3D 정보가 섞이지 않는다", async () => {
  const { syncPetModel, changeCoat, fetchPetModel } = await reload();
  const kong = syncPetModel(KONG, A);
  calls[0].reply(200, answer("shih-tzu", "long"));
  await kong;
  assert.equal(await fetchPetModel(BORI), null, "앞사람의 강아지가 보이지 않는다");
  const bori = syncPetModel(BORI, B);
  calls[1].reply(200, answer("pug"));
  await bori;
  await changeCoat(KONG, "short");
  assert.deepEqual([saved(KONG).baseModel, saved(BORI).baseModel], ["shih-tzu-trim", "pug"]);
  await syncPetModel(BORI, []);
  assert.deepEqual([saved(KONG).baseModel, saved(BORI)], ["shih-tzu-trim", null]);
});

test("만드는 도중 강아지가 바뀌어도 결과는 처음 그 강아지에게만 저장한다", async () => {
  const { syncPetModel } = await reload();
  const kong = syncPetModel(KONG, A);
  const bori = syncPetModel(BORI, B);
  calls[0].reply(200, answer("shiba"));
  await kong;
  assert.deepEqual([saved(KONG).baseModel, saved(BORI).status, saved(BORI).baseModel], ["shiba", "processing", null]);
  calls[1].reply(422, { failureReason: "no_dog" });
  await bori;
  assert.deepEqual([saved(KONG).status, saved(BORI).status], ["ready", "failed"]);
});

test("사진은 있는데 3D 정보가 없으면 한 번만 만든다", async () => {
  const { syncPetModel } = await reload();
  await syncPetModel(KONG, []);
  assert.equal(calls.length, 0, "사진이 없으면 만들지 않는다");
  const first = syncPetModel(KONG, A);
  const again = syncPetModel(KONG, A); // 저장 직후에는 화면과 저장하는 쪽이 함께 부른다
  assert.equal(calls.length, 1);
  calls[0].reply(422, { failureReason: "no_dog" });
  await Promise.all([first, again]);
  await syncPetModel(KONG, A);
  assert.equal(calls.length, 1, "실패한 뒤에는 저절로 다시 만들지 않는다");
  assert.equal(saved().status, "failed");
});

test("옛 3D 정보는 옮기지 않고 지운다", async () => {
  const { removeOldPetModel, fetchPetModel } = await reload();
  localStorage.setItem("pet-model", JSON.stringify({ baseModel: "shiba", status: "ready" }));
  localStorage.setItem("pet-model:kong", JSON.stringify({ baseModel: "pug", status: "ready" }));
  assert.equal(await fetchPetModel(BORI), null);
  removeOldPetModel();
  assert.equal(localStorage.getItem("pet-model"), null);
  assert.equal(saved(KONG).baseModel, "pug");
});

test("로그인하지 않았거나 강아지가 없으면 만들지도, 저장하지도, 오류를 남기지도 않는다", async (t) => {
  const error = t.mock.method(console, "error", () => {});
  const { watchPetModel } = await reload();
  const heard = [];
  watchPetModel(null, (...args) => heard.push(args))();
  await settle();
  assert.deepEqual([heard.length, calls.length, localStorage.length, error.mock.callCount()], [0, 0, 0, 0]);
});

test("다른 계정으로 바뀌면 앞 강아지의 소식은 더 듣지 않는다", async () => {
  const { watchPetModel } = await reload();
  const heard = [];
  const listen = (petId, model) => heard.push([petId, model?.status, model?.baseModel ?? null]);
  const stop = watchPetModel({ petId: KONG, images: A }, listen);
  await settle();
  assert.deepEqual(heard.at(-1), [KONG, "processing", null]);
  stop(); // 로그아웃
  heard.length = 0;
  watchPetModel({ petId: BORI, images: B }, listen);
  calls[0].reply(200, answer("shiba"));
  await settle();
  assert.equal(saved(KONG).baseModel, "shiba");
  assert.ok(heard.length > 0 && heard.every(([petId]) => petId === BORI));
  calls[1].reply(200, answer("pug"));
  await settle();
  assert.deepEqual(heard.at(-1), [BORI, "ready", "pug"]);
});
