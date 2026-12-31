// 실행: node --test src/features/community/consult.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소와 확장자 없는 주소를 몰라서 src/ 아래 .ts 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(name.startsWith("./") && !name.endsWith(".ts") ? `${name}.ts` : name, context);
  },
});
const { dogFacts, exampleAiReply, intentOf, isUrgent } = await import("./consultText.ts");
const { fetchMyConsults, fetchVets, playVet, sendConsult, sendFollowUp } = await import("./api.ts");

const reply = exampleAiReply(null, "어제부터 토해요");
const get = async (id) => (await fetchMyConsults()).find(({ consultId }) => consultId === id);

test("모르는 강아지 정보는 뺀다", () => {
  const dog = { birthDate: "2023-05-01", breed: "maltese", weightKg: 4.5, allergies: [{ name: "닭" }] };
  assert.equal(dogFacts(dog, "2026-12-31"), "3살 · 말티즈 · 4.5kg · 닭 알레르기");
  assert.equal(dogFacts({ ...dog, birthDate: "2026-10-01", allergies: [] }, "2026-12-31"), "2개월 · 말티즈 · 4.5kg");
  assert.equal(dogFacts({ birthDate: null, breed: null, weightKg: null, allergies: [] }), "");
});

test("위험한 말은 고른 주제보다 먼저 본다", () => {
  for (const text of ["콩이가 피를 토하고 축 늘어져요", "피가 나요", "숨을 못 쉬어요", "초콜릿을 먹었어요"]) assert.equal(exampleAiReply("피부", text).isUrgent, true, text);
  for (const text of ["피부를 긁어요", "소피가 토해요", "어제부터 토해요"]) assert.equal(isUrgent(text), false, text);
});

test("근거가 없으면 출처 없이 모른다고 하고, 아는 주제는 출처를 단다", () => {
  assert.equal(exampleAiReply(null, "자꾸 벽을 보고 있어요").source, null);
  assert.ok(exampleAiReply("설사", "계속 그래요").source);
  assert.ok(reply.source);
});

test("단골이 있으면 단골에 먼저 보내고, 추가 질문은 답변 뒤에 한 번만 한다", async () => {
  const { consultId: id } = await sendConsult("어제부터 토해요", reply, "example-vet-b", false);
  assert.deepEqual([(await get(id)).sentTo, (await get(id)).regularVet], ["regular", "예시 동물병원 B"]);
  assert.equal((await fetchVets()).filter(({ isRegular }) => isRegular).length, 1);
  await assert.rejects(sendFollowUp(id, "밥은 줘도 되나요?"));
  await playVet(id);
  await playVet(id);
  assert.equal((await get(id)).status, "answered");
  await sendFollowUp(id, "밥은 줘도 되나요?");
  await assert.rejects(sendFollowUp(id, "또 물어봐도 되나요?"));
  await playVet(id);
  assert.equal((await get(id)).status, "done");
});

test("홈에서 쓴 말을 상담, 정보, 사진 찾기로 나눈다", () => {
  for (const text of ["콩이가 어제부터 토해요", "자꾸 발을 핥아요", "피를 토하는 사진이에요"]) assert.equal(intentOf(text), "consult", text);
  for (const text of ["강아지 이빨은 어떻게 닦아요?", "목욕 방법 알려 주세요"]) assert.equal(intentOf(text), "info", text);
  for (const text of ["산책 옷 입은 사진", "패딩 입은 친구", "발 핥는 사진 보여줘"]) assert.equal(intentOf(text), "photo", text);
});

test("단골이 없으면 바로 공용 목록에 올린다", async () => {
  const { consultId: id, consults } = await sendConsult("어제부터 토해요", reply, null, false);
  assert.deepEqual([consults[0].consultId, (await get(id)).sentTo], [id, "everyone"]);
  const toAll = await sendConsult("어제부터 토해요", reply, "example-vet-b", true); // 단골이 있어도 한 번에 모두에게 보낸다
  assert.deepEqual([toAll.consults.length, toAll.consults[0].sentTo], [consults.length + 1, "everyone"]);
  await assert.rejects(sendConsult("  ", reply, null, false));
});
