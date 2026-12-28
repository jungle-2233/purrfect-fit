// 실행: node --test src/entities/pet/serverPhotos.test.mjs
// 서버에 저장한 사진과 3D 정보가 이어지는지 본다.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

// node는 "@/" 주소와 확장자가 없는 주소를 몰라서 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { saveDogProfile } = await import("./api.ts");
const { photoKeyOf, prepareModel, retryPetModel, syncPetModel, watchPetModel } = await import("./petModel.ts");

const dataUrl = (text) => `data:image/jpeg;base64,${btoa(text)}`;
const body = { name: "콩이", allergyStatus: "unknown", allergies: [], preferences: { like: [], dislike: [] } };
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const model = () => JSON.parse(localStorage.getItem("pet-model:kong"));

let files; // 파일 경로 => 내용
let images; // 방향 => 파일 경로
let looks; // 사진 읽는 서버가 받은 사진 묶음
let downloads;
let sign = 0; // 주소를 줄 때마다 바뀌는 뒤쪽 글자
let count = 0;
const url = (path) => `https://bucket.test${path}?X-Amz-Signature=${sign}`;
const pet = () => {
  sign++;
  return { petId: "kong", ...body, images: Object.entries(images).map(([angle, path]) => ({ angle, imageUrl: url(path) })) };
};
const put = (angle, text) => {
  const path = `/pets/kong/${count++}.jpg`;
  files.set(path, text);
  images[angle] = path;
};

beforeEach(() => {
  [files, images, looks, downloads] = [new Map(), {}, [], []];
  const store = new Map();
  globalThis.window = new EventTarget();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
  globalThis.fetch = async (address, { method = "GET", body: sent } = {}) => {
    if (address === "/api/dog-look") {
      looks.push(JSON.parse(sent).images.map(({ imageUrl }) => imageUrl));
      return Response.json({ look: { version: 2, colors: {} }, kind: "shiba", coat: "short", isSimilar: false });
    }
    if (address.startsWith("https://bucket.test")) {
      downloads.push(address);
      const { pathname, search } = new URL(address);
      // 가장 최근에 준 주소만 열린다
      if (search !== `?X-Amz-Signature=${sign}` || !files.has(pathname)) return new Response("만료", { status: 403 });
      return new Response(new Blob([files.get(pathname)], { type: "image/jpeg" }));
    }
    const angle = address.match(/images\/(\w+)$/)?.[1];
    if (method === "PUT") put(angle, await sent.get("file").text());
    return Response.json(address === "/api/pets" && method === "GET" ? [pet()] : pet());
  };
});

test("주소 뒤쪽만 바뀌면 같은 사진이고 3D를 다시 만들지 않는다", async () => {
  put("front", "a1");
  const first = pet().images;
  await syncPetModel("kong", first);
  assert.equal(model().status, "ready");
  const later = pet().images;
  assert.notEqual(later[0].imageUrl, first[0].imageUrl);
  assert.equal(photoKeyOf(later), photoKeyOf(first));
  await syncPetModel("kong", later);
  assert.equal(looks.length, 1);
});

test("서버에서 사진이 바뀌었으면 다시 만든다. 다른 브라우저에서 바꾼 것도 같다", async () => {
  put("front", "b1");
  await syncPetModel("kong", pet().images);
  put("front", "b2");
  watchPetModel({ petId: "kong", images: pet().images, photoUrl: null }, () => {});
  await settle();
  assert.deepEqual(looks, [[dataUrl("b1")], [dataUrl("b2")]]);
});

test("온보딩에서 미리 만든 3D를 저장한 뒤에도 이어서 쓴다. 저장 직후 화면이 함께 불러도 한 번이다", async () => {
  const picked = [{ angle: "front", imageUrl: dataUrl("c1") }, { angle: "left", imageUrl: dataUrl("c2") }];
  prepareModel(picked);
  const profile = await saveDogProfile({ ...body, images: picked, photoUrl: null }, null);
  const saving = syncPetModel("kong", profile.images);
  watchPetModel({ ...profile, images: pet().images }, () => {});
  await saving;
  await settle();
  assert.equal(looks.length, 1);
  assert.equal(downloads.length, 0, "방금 올린 사진은 다시 내려받지 않는다");
  assert.deepEqual([model().status, model().photoKey], ["ready", photoKeyOf(pet().images)]);
});

test("프로필에서 사진을 바꿔 저장하면 바뀐 사진으로 한 번 다시 만든다", async () => {
  put("front", "d1");
  const saved = { ...pet(), photoUrl: null };
  await syncPetModel("kong", saved.images);
  const profile = await saveDogProfile({ ...saved, images: [{ angle: "front", imageUrl: dataUrl("d2") }] }, saved);
  await Promise.all([syncPetModel("kong", profile.images), syncPetModel("kong", pet().images)]);
  assert.deepEqual(looks, [[dataUrl("d1")], [dataUrl("d2")]]);
});

test("서버 사진은 받아서 data URL로 바꿔 보내고, 주소가 만료됐으면 다시 조회한다", async () => {
  put("front", "e1");
  const old = pet().images;
  pet(); // 새 주소가 나와서 앞의 주소는 만료됐다
  await retryPetModel("kong", old);
  assert.deepEqual(looks, [[dataUrl("e1")]]);
  assert.equal(downloads.length, 2);
  assert.equal(model().status, "ready");
});

test("사진을 받을 수 없으면 실패로 남기고, 사진 읽는 서버는 부르지 않는다", async () => {
  put("front", "f1");
  const { images: gone } = pet();
  files.clear();
  await syncPetModel("kong", gone);
  assert.deepEqual([model().status, model().failureReason, looks.length], ["failed", "unavailable", 0]);
});
