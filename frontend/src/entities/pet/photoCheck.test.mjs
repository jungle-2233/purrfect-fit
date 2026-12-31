// 실행: node --test src/entities/pet/photoCheck.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { beforeEach, mock } from "node:test";

registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(/^\.\/\w+$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { adviceOf, checkPetPhoto } = await import("./photoCheck.ts");

const front = { angle: "front", imageUrl: "data:image/jpeg;base64,AAAA" };
let sent;
const answer = (status, data) => {
  globalThis.fetch = async (url, { method, body }) => {
    sent = [`${method} ${url}`, JSON.parse(body)];
    return Response.json(data, { status });
  };
};

beforeEach(() => {
  sent = null;
});

test("고른 사진 한 장을 보내고, 괜찮으면 아무 말도 하지 않는다", async () => {
  answer(200, { problem: null });
  assert.equal(await checkPetPhoto(front), null);
  assert.deepEqual(sent, ["POST /api/dog-maker/check", front]);
});

test("정면에 강아지나 얼굴이 안 보이거나 너무 어두우면 막고, 강아지가 있으면 보호자가 그대로 쓰겠다고 할 수 있다", async () => {
  answer(200, { problem: "no_dog" });
  const noDog = await checkPetPhoto(front);
  assert.deepEqual([noDog.isBlocking, noDog.canUse], [true, false]);
  for (const problem of ["no_face", "too_dark"]) {
    answer(200, { problem });
    const advice = await checkPetPhoto(front);
    assert.deepEqual([advice.isBlocking, advice.canUse], [true, true]);
  }
});

test("다른 방향과 조금 아쉬운 사진은 권하기만 한다", () => {
  for (const problem of ["no_dog", "no_face", "too_dark"]) assert.equal(adviceOf(problem, "left").isBlocking, false);
  for (const problem of ["dark", "bright", "blurry", "small", "many"]) assert.equal(adviceOf(problem, "front").isBlocking, false);
});

test("서버가 바쁘거나 꺼졌거나 모르는 답을 주면 막지 않는다", async () => {
  const warn = mock.method(console, "warn", () => {});
  answer(503, { failureReason: "busy" });
  assert.equal(await checkPetPhoto(front), null);
  globalThis.fetch = async () => {
    throw new TypeError("offline");
  };
  assert.equal(await checkPetPhoto(front), null);
  assert.equal(warn.mock.callCount(), 2);
  warn.mock.restore();
  assert.equal(adviceOf("new_problem", "front"), null);
});
