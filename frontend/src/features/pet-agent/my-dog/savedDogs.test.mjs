// 옷을 미리 만들 때, 내 옷장에 나올 강아지를 바르게 고르는지 본다.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../../", import.meta.url);
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(name.slice(2) + ".ts", src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? name + ".ts" : name, context);
  },
});
const { savedDogs } = await import("./savedDogs.ts");
const { photoKeyOf } = await import("../../../entities/pet/petModel.ts");
hooks.deregister();

const saved = new Map();
globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null };
let account = { customModelId: null, photoKey: null }; // 서버에 저장한 3D의 번호
globalThis.fetch = async (url, { method = "GET" } = {}) => {
  assert.deepEqual([method, url], ["GET", "/api/pets/p/custom-model"], "3D 서버에 묻거나 새로 만들지 않는다");
  return Response.json(account);
};

const images = [{ angle: "front", imageUrl: "https://photos.example/a.jpg?key=1" }],
  photoKey = photoKeyOf(images),
  dog = { petId: "p", photoUrl: null, images },
  look = { version: 2, colors: { base: "#aa7744" } };
const save = (name, value) => saved.set(`${name}:p`, JSON.stringify(value));

test("사진이 없으면 기본 강아지가 나온다", async () => {
  assert.deepEqual(await savedDogs({ ...dog, images: [] }), [{ baseUrl: "/dogs/curly-white/", look: null }]);
});

test("사진으로 만든 강아지를 먼저 받아 보고, 아직이면 비슷한 강아지를 쓴다", async () => {
  assert.deepEqual(await savedDogs(dog), [], "아직 고르는 중이면 비워 둔다");
  save("pet-model", { baseModel: "shiba", look, status: "ready", photoKey });
  const similar = { baseUrl: "/breed-test/shiba/", look };
  assert.deepEqual(await savedDogs(dog), [similar]);
  save("custom-dog", { id: "abc", photoKey });
  assert.deepEqual(await savedDogs(dog), [{ baseUrl: "/api/dog-maker/dogs/abc/", look: null }, similar]);
  save("custom-dog", { id: "abc", photoKey: "다른 사진" });
  assert.deepEqual(await savedDogs(dog), [similar]);
  account = { customModelId: "other-device", photoKey };
  assert.deepEqual(await savedDogs(dog), [{ baseUrl: "/api/dog-maker/dogs/other-device/", look: null }, similar]);
});
