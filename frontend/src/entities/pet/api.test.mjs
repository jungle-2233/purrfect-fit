// 실행: node --test src/entities/pet/api.test.mjs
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
const { fetchConfirmed, fetchDogProfile, isLoginRequired, PhotoSaveError, removeOldPhotos, saveDogProfile } = await import("./api.ts");
const { eraseQuestion } = await import("./changes.ts");
const { BREEDS, breedName } = await import("./breeds.ts");

const chicken = { code: "chicken", name: "닭" };
const beef = { code: "beef", name: "소" };
const duck = { code: null, name: "오리" };
const photo = (angle, text = angle) => ({ angle, imageUrl: `data:image/jpeg;base64,${btoa(text)}` });
/** 서버가 준 사진. sign은 열 때마다 바뀌는 뒤쪽 글자다. */
const onServer = (angle, id = angle, sign = 1) => ({ angle, imageUrl: `https://bucket.test/pets/p1/${id}.jpg?sign=${sign}` });
const body = {
  name: "콩이", breed: "maltese", birthDate: null, isBirthDateEstimated: false,
  weightKg: 4, neckCm: null, chestCm: 38, backCm: null,
  allergyStatus: "has", allergies: [chicken], preferences: { like: ["간식"], dislike: [] },
};
const pet = { petId: "p1", ...body, images: [] };
const kong = { ...pet, photoUrl: null };

let requests;
let store;
/** 서버 대신 정해 둔 답을 준다. */
function answer(status, body) {
  globalThis.fetch = async (url, { method = "GET", body: sent } = {}) => {
    requests.push({ url, method, body: sent && JSON.parse(sent) });
    return new Response(JSON.stringify(body), { status });
  };
}

/** 사진을 받아 두는 서버. failing에 있는 방향은 올리거나 지울 때 실패하고, needsOne이면 마지막 사진을 지울 수 없다. */
function photoServer(saved = []) {
  const server = { images: saved, failing: new Set() };
  let count = 0;
  globalThis.fetch = async (url, { method = "GET", body: sent, headers } = {}) => {
    const angle = url.match(/images\/(\w+)$/)?.[1];
    const file = sent instanceof FormData ? await sent.get("file").text() : null;
    requests.push(angle ? [method, angle, file].filter(Boolean).join(" ") : `${method} ${url}`);
    if (!angle) return Response.json({ ...pet, images: server.images });
    if (server.failing.has(angle)) return Response.json({ detail: "실패" }, { status: 503 });
    if (method === "DELETE" && server.needsOne && server.images.length === 1) return Response.json({ detail: "지울 수 없어요." }, { status: 409 });
    if (method === "PUT") assert.equal(new Headers(headers).get("Content-Type"), null, "경계 글자는 브라우저가 넣는다");
    server.images = server.images.filter((image) => image.angle !== angle);
    if (method === "DELETE") return new Response(null, { status: 204 });
    server.images = [...server.images, onServer(angle, `new${count++}`)];
    return Response.json({ ...pet, images: server.images });
  };
  return server;
}

beforeEach(() => {
  requests = [];
  store = new Map();
  globalThis.window = new EventTarget();
  globalThis.localStorage = {
    get length() {
      return store.size;
    },
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => store.delete(key),
  };
});

test("먼저 등록한 강아지와 서버의 사진을 읽는다", async () => {
  const front = onServer("front");
  answer(200, [{ ...pet, images: [front] }, { ...pet, petId: "p2" }]);
  assert.deepEqual(await fetchDogProfile(), { ...pet, images: [front], photoUrl: front.imageUrl });
  answer(200, []);
  assert.equal(await fetchDogProfile(), null);
});

test("브라우저에 남은 옛 사진만 지운다", () => {
  for (const key of ["dog-photos:p1", "pet-model:p1", "dog-photos:new", "dog-photos:p2"]) store.set(key, "[]");
  removeOldPhotos();
  assert.deepEqual([...store.keys()], ["pet-model:p1"]);
});

test("로그인이 필요한 실패를 구분한다", async () => {
  answer(401, { detail: "로그인이 필요합니다." });
  await assert.rejects(fetchDogProfile(), (error) => isLoginRequired(error));
  answer(500, {});
  await assert.rejects(fetchDogProfile(), (error) => !isLoginRequired(error));
});

test("새 강아지는 등록한 뒤 사진을 한 장씩 올린다", async () => {
  photoServer();
  const profile = await saveDogProfile({ ...body, images: [photo("front"), photo("left")], photoUrl: null }, null);
  assert.deepEqual(requests, ["POST /api/pets", "PUT front front", "PUT left left"]);
  assert.deepEqual(profile.images.map(({ angle }) => angle), ["front", "left"]);
  assert.equal(profile.photoUrl, profile.images[0].imageUrl);
  assert.equal(store.size, 0, "브라우저에는 저장하지 않는다");
});

test("등록할 때 보내는 값에 사진은 없다", async () => {
  answer(201, pet);
  await saveDogProfile({ ...body, images: [], photoUrl: null }, null);
  assert.deepEqual(requests, [{ url: "/api/pets", method: "POST", body }]);
});

test("바꾼 사진만 먼저 올리고, 지운 사진만 지운다", async () => {
  const saved = { ...kong, images: [onServer("front"), onServer("left"), onServer("right")] };
  photoServer(saved.images);
  const next = { ...saved, images: [onServer("front", "front", 2), photo("left", "new left")] };
  const profile = await saveDogProfile(next, saved);
  assert.deepEqual(requests, ["PATCH /api/pets/p1", "PUT left new left", "DELETE right"]);
  assert.deepEqual(profile.images.map(({ angle }) => angle).sort(), ["front", "left"]);
});

test("화면을 연 뒤 다른 곳에서 올린 사진은 지우지 않는다", async () => {
  photoServer([onServer("front"), onServer("back")]);
  const saved = { ...kong, images: [onServer("front")] };
  const profile = await saveDogProfile({ ...saved, weightKg: 5 }, saved);
  assert.deepEqual(requests, ["PATCH /api/pets/p1"]);
  assert.equal(profile.images.length, 2);
});

test("사진 일부가 실패하면 성공한 것은 두고, 다시 저장할 때 실패한 사진만 보낸다", async (t) => {
  t.mock.method(console, "error", () => {});
  let heard = 0;
  window.addEventListener("dog-profile-change", () => heard++);
  const server = photoServer();
  server.failing.add("left");
  const wanted = { ...body, images: [photo("front"), photo("left"), photo("right")], photoUrl: null };
  const error = await saveDogProfile(wanted, null).catch((reason) => reason);
  assert.ok(error instanceof PhotoSaveError);
  assert.deepEqual(error.angles, ["left"]);
  assert.match(error.message, /왼쪽 사진은 저장하지 못했어요/);
  assert.deepEqual(error.profile.images.map(({ angle }) => angle), ["front", "right"]);
  assert.equal(heard, 1, "저장된 만큼은 다른 화면에 알린다");

  requests = [];
  server.failing.clear();
  const profile = await saveDogProfile({ ...wanted, images: error.images }, error.profile);
  assert.deepEqual(requests, ["PATCH /api/pets/p1", "PUT left left"], "두 번 등록하지 않는다");
  assert.deepEqual(profile.images.map(({ angle }) => angle).sort(), ["front", "left", "right"]);
});

test("지우지 못한 사진도 다시 저장할 때 다시 지운다", async (t) => {
  t.mock.method(console, "error", () => {});
  const saved = { ...kong, images: [onServer("front"), onServer("left")] };
  const server = photoServer(saved.images);
  server.failing.add("left");
  const error = await saveDogProfile({ ...saved, images: [onServer("front")] }, saved).catch((reason) => reason);
  assert.deepEqual(error.images.map(({ angle }) => angle), ["front"]);
  requests = [];
  server.failing.clear();
  await saveDogProfile({ ...saved, images: error.images }, error.profile);
  assert.deepEqual(requests, ["PATCH /api/pets/p1", "DELETE left"]);
});

test("서버가 지울 수 없다고 한 사진은 까닭을 알리고 칸에 되돌린다", async (t) => {
  t.mock.method(console, "error", () => {});
  const saved = { ...kong, images: [onServer("front")] };
  photoServer(saved.images).needsOne = true;
  const error = await saveDogProfile({ ...saved, images: [] }, saved).catch((reason) => reason);
  assert.equal(error.message, "프로필은 저장했어요. 지울 수 없어요.");
  assert.deepEqual(error.images, saved.images);
  assert.deepEqual(error.angles, []);

  const profile = await saveDogProfile({ ...saved, images: [photo("left")] }, saved);
  assert.deepEqual(profile.images.map(({ angle }) => angle), ["left"], "다른 방향으로 한 번에 바꿀 수 있다");
});

test("로그인이 끝나 있어도 이어 받은 뒤 같은 사진을 다시 보낸다", async () => {
  const sent = [];
  let isExpired = true;
  globalThis.fetch = async (url, { body: data } = {}) => {
    if (url.endsWith("/refresh")) {
      isExpired = false;
      return new Response("{}");
    }
    if (!(data instanceof FormData)) return Response.json(pet);
    sent.push(await data.get("file").text());
    return isExpired ? Response.json({}, { status: 401 }) : Response.json({ ...pet, images: [onServer("front")] });
  };
  await saveDogProfile({ ...kong, images: [photo("front")] }, kong);
  assert.deepEqual(sent, ["front", "front"]);
});

test("고친 칸만 보낸다", async () => {
  answer(200, pet);
  await saveDogProfile({ ...kong, weightKg: 5, chestCm: null }, kong, { ...kong, allergies: [chicken, beef] });
  assert.deepEqual(requests, [{ url: "/api/pets/p1", method: "PATCH", body: { weightKg: 5, chestCm: null } }]);
});

test("알레르기를 고쳐도 그 사이 추천 대화가 더한 원료는 남는다", async () => {
  answer(200, pet);
  const latest = { ...kong, allergies: [chicken, beef] };
  await saveDogProfile({ ...kong, allergies: [chicken, duck] }, kong, latest);
  await saveDogProfile({ ...kong, allergies: [duck] }, kong, latest);
  assert.deepEqual(requests.map(({ body }) => body.allergies), [[chicken, beef, duck], [beef, duck]]);
});

test("이름이 달라도 코드가 같으면 같은 원료로 본다", async () => {
  answer(200, pet);
  const saved = { ...kong, allergies: [chicken, beef] };
  const latest = { ...kong, allergies: [{ code: "chicken", name: "닭고기" }, beef] }; // 그 사이 이름만 바뀜
  await saveDogProfile({ ...saved, allergies: [beef] }, saved, latest); // 닭을 뺌
  await saveDogProfile({ ...saved, allergies: [chicken] }, saved, latest); // 소를 뺌
  assert.deepEqual(requests.map(({ body }) => body.allergies), [[beef], [{ code: "chicken", name: "닭고기" }]]);
});

test("묻는 동안 원료가 더해지면 새 이름으로 다시 묻고, 마지막에 읽은 값을 돌려준다", async () => {
  const none = { ...kong, allergyStatus: "none", allergies: [] };
  const questionOf = (latest) => eraseQuestion(none, kong, latest);
  const asked = [];
  answer(200, [pet]);
  const confirmed = await fetchConfirmed(questionOf, async (question) => {
    asked.push(question);
    answer(200, [{ ...pet, allergies: [chicken, beef] }]);
    return true;
  });
  assert.deepEqual(asked, ["저장된 닭 알레르기가 지워져요. 바꿀까요?", "저장된 닭, 소 알레르기가 지워져요. 바꿀까요?"]);
  assert.deepEqual(confirmed.latest.allergies, [chicken, beef]);

  assert.equal(await fetchConfirmed(questionOf, async () => false), null); // 취소
  requests = [];
  await fetchConfirmed(() => null, assert.fail); // 물을 것이 없으면 한 번만 읽는다
  assert.equal(requests.length, 1);
});

test("없음이나 모름으로 바꾸면 최신 원료 이름을 묻고 빈 목록을 보낸다", async () => {
  answer(200, pet);
  const latest = { ...kong, allergies: [chicken, beef] };
  const none = { ...kong, allergyStatus: "none", allergies: [] };
  assert.deepEqual(eraseQuestion(none, kong, latest), "저장된 닭, 소 알레르기가 지워져요. 바꿀까요?");
  await saveDogProfile(none, kong, latest);
  assert.deepEqual(requests[0].body, { allergyStatus: "none", allergies: [] });

  assert.deepEqual(eraseQuestion({ ...kong, allergies: [duck] }, kong, latest), null); // 원료가 남으면 묻지 않는다
  assert.deepEqual(eraseQuestion({ ...none, weightKg: 5 }, none, latest), null); // 알레르기를 안 고쳤으면 묻지 않는다
});

test("견종 코드를 이름으로 바꾸고, 모르는 코드는 그대로 보여 준다", () => {
  assert.equal(BREEDS.length, 17);
  assert.equal(breedName("maltese"), "말티즈");
  assert.equal(breedName("new_breed"), "new_breed");
  assert.equal(breedName(null), null);
});
