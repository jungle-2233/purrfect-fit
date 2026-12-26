// 실행: node --test src/entities/pet/api.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";

// node는 "@/" 주소와 확장자가 없는 주소를 몰라서 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(name === "./images" || name === "./changes" ? `${name}.ts` : name, context);
  },
});
const { fetchConfirmed, fetchDogProfile, isLoginRequired, isStorageFull, saveDogProfile } = await import("./api.ts");
const { eraseQuestion } = await import("./changes.ts");
const { BREEDS, breedName } = await import("./breeds.ts");

const chicken = { code: "chicken", name: "닭" };
const beef = { code: "beef", name: "소" };
const duck = { code: null, name: "오리" };
const front = { angle: "front", imageUrl: "data:front" };
const body = {
  name: "콩이", breed: "maltese", birthDate: null, isBirthDateEstimated: false,
  weightKg: 4, neckCm: null, chestCm: 38, backCm: null,
  allergyStatus: "has", allergies: [chicken], preferences: { like: ["간식"], dislike: [] },
};
const pet = { petId: "p1", ...body };
const kong = { ...pet, images: [], photoUrl: null };

let requests;
let photos;
/** 서버 대신 정해 둔 답을 준다. */
function answer(status, body) {
  globalThis.fetch = async (url, { method = "GET", body: sent } = {}) => {
    requests.push({ url, method, body: sent && JSON.parse(sent) });
    return new Response(JSON.stringify(body), { status });
  };
}

beforeEach(() => {
  requests = [];
  photos = new Map();
  globalThis.window = new EventTarget();
  globalThis.localStorage = {
    getItem: (key) => photos.get(key) ?? null,
    setItem: (key, value) => photos.set(key, value),
    removeItem: (key) => photos.delete(key),
  };
});

test("먼저 등록한 강아지에 이 브라우저의 사진을 붙인다", async () => {
  photos.set("dog-photos:p1", JSON.stringify([front]));
  answer(200, [pet, { ...pet, petId: "p2" }]);
  assert.deepEqual(await fetchDogProfile(), { ...pet, images: [front], photoUrl: "data:front" });
  answer(200, []);
  assert.equal(await fetchDogProfile(), null);
});

test("저장된 사진이 깨져 있어도 프로필은 읽는다", async (t) => {
  t.mock.method(console, "error", () => {});
  photos.set("dog-photos:p1", "[{깨진 값");
  answer(200, [pet]);
  assert.deepEqual(await fetchDogProfile(), kong);
});

test("로그인이 필요한 실패를 구분한다", async () => {
  answer(401, { detail: "로그인이 필요합니다." });
  await assert.rejects(fetchDogProfile(), (error) => isLoginRequired(error));
  answer(500, {});
  await assert.rejects(fetchDogProfile(), (error) => !isLoginRequired(error));
});

test("새 강아지는 전부 보내고 사진은 서버가 준 번호로 저장한다", async () => {
  answer(201, pet);
  assert.equal((await saveDogProfile({ ...body, images: [front], photoUrl: "data:front" }, null)).photoUrl, "data:front");
  assert.deepEqual(requests, [{ url: "/api/pets", method: "POST", body }]);
  assert.deepEqual([...photos.keys()], ["dog-photos:p1"]);
});

test("사진 공간이 모자라면 서버에 등록하지 않는다", async () => {
  answer(201, pet);
  localStorage.setItem = () => {
    throw new DOMException("", "QuotaExceededError");
  };
  await assert.rejects(saveDogProfile(kong, null), isStorageFull);
  assert.deepEqual(requests, []);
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
