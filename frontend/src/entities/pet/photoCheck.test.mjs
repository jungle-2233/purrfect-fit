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

test("정면에 강아지나 얼굴이 안 보이거나 너무 어두우면 다시 고르게 한다", async () => {
  for (const problem of ["no_dog", "no_face", "too_dark"]) {
    answer(200, { problem });
    const advice = await checkPetPhoto(front);
    assert.equal(advice.isBlocking, true);
    assert.doesNotMatch(advice.softText, /다시 골라/);
  }
});

test("다른 방향과 조금 아쉬운 사진은 권하기만 한다", () => {
  for (const problem of ["no_dog", "no_face", "too_dark"]) assert.equal(adviceOf(problem, "left").isBlocking, false);
  for (const problem of ["dark", "bright", "blurry", "small", "many"]) assert.equal(adviceOf(problem, "front").isBlocking, false);
});

test("방향이 틀려 보이면 막지 않고 맞는지 묻는다", () => {
  const side = adviceOf("side_face", "front");
  assert.equal(side.isBlocking, false);
  assert.match(side.text, /옆모습 같아요\. 정면 사진이 맞나요\?/);
  for (const [angle, place] of [["left", "옆"], ["right", "옆"], ["back", "뒤"]]) {
    const front = adviceOf("front_view", angle);
    assert.equal(front.isBlocking, false);
    assert.ok(front.text.startsWith(`정면 사진 같아요. ${place}에서 찍은 사진이 맞나요?`), front.text);
  }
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
