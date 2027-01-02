// 실행: node --test src/features/community/consult.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";

// node는 "@/" 주소와 확장자 없는 주소를 몰라서 src/ 아래 .ts 파일로 바꿔 준다.
registerHooks({
  resolve: (name, context, next) => {
    if (name.startsWith("@/")) return next(new URL(`../../${name.slice(2)}.ts`, import.meta.url).href, context);
    return next(name.startsWith("./") && !name.endsWith(".ts") ? `${name}.ts` : name, context);
  },
});
const { allergyNote, consultTitle, dogFacts, isUrgent, pastConsult, topicOf } = await import("./consultText.ts");
const { findLabel } = await import("./text.ts");
const { askAi, sendConsult, sendFollowUp } = await import("./api.ts");

const question = { consultId: "c1", petId: "p1", topic: "vomiting", question: "어제부터 토해요" };

/** 서버 대신 정해 둔 상태 코드를 차례로 주고, 받은 요청을 남긴다. */
function serve(...statuses) {
  const requests = [];
  globalThis.fetch = async (url, { method = "GET", body }) => {
    requests.push([method, url, ...(body ? [JSON.parse(body)] : [])]);
    return Response.json([], { status: statuses.shift() ?? 200 });
  };
  return requests;
}

test("모르는 강아지 정보는 뺀다", () => {
  const dog = { birthDate: "2023-05-01", breed: "maltese", weightKg: 4.5, allergies: ["닭"] };
  assert.equal(dogFacts(dog, "2026-12-31"), "3살 · 말티즈 · 4.5kg · 닭 알레르기");
  assert.equal(dogFacts({ ...dog, birthDate: "2026-10-01", allergies: [] }, "2026-12-31"), "2개월 · 말티즈 · 4.5kg");
  assert.equal(dogFacts({ birthDate: null, breed: null, weightKg: null, allergies: [] }), "");
});

test("위험한 말과 상담 주제를 가려낸다", () => {
  for (const text of ["콩이가 피를 토하고 축 늘어져요", "피가 나요", "숨을 못 쉬어요", "초콜릿을 먹었어요", "포도를 먹였어요", "양파를 먹어 버렸어요", "양파를 먹어버렸어요", "포도를\n먹었어요", "어제 먹은 게 포도예요", "닭 뼈를 삼켰어요", "몸이 축 처졌어요", "헛구역질만 계속해요", "헛구역질을\n계속해요", "귀에서 피"]) assert.equal(isUrgent(text), true, text);
  for (const text of ["포도 먹여도 돼요?", "피부를 긁어요", "소피가 토해요", "어제부터 토해요"]) assert.equal(isUrgent(text), false, text);
  assert.deepEqual(["어제부터 토해요", "자꾸 긁어요", "우유 줘도 돼요?", "벽을 보고 있어요"].map(topicOf), ["vomiting", "skin", "food", null]);
});

test("홈에서 사진을 찾아도 위험한 말은 병원 안내로 이어진다", () => {
  for (const text of ["피를 토해요", "포도를 먹었어요", "경련을 해요", "피를 토하는 사진 보여줘"]) assert.equal(isUrgent(findLabel(text)), true, text);
  for (const text of ["산책 옷 입은 사진 보여줘", "어제부터 토해요"]) assert.equal(isUrgent(findLabel(text)), false, text);
});

test("위험한 말 목록이 백엔드와 같다", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const list = (code, start, end, word) => [...code.slice(code.indexOf(start), code.indexOf(end)).matchAll(word)].map(([, words]) => words).join("|");
  const front = read("./consultText.ts");
  const back = read("../../../../backend/app/consults/answers.py");
  const words = list(front, "const URGENT", "const EATEN", /String\.raw`(.+?)`/g);
  assert.ok(words.length > 0);
  assert.equal(words, list(back, "_URGENT = ", "_EATEN = ", /r"(.+)"/g));
  assert.equal(front.match(/const EATEN = \/(.+)\/;/)[1], list(back, "_EATEN = ", "URGENT_ANSWER = ", /r"(.+)"/g).replaceAll("||", "|"));
});

// 백엔드 test_consults.py와 같은 문장이다
test("다친 것과 삼킨 것도 위험으로 보고, 평범한 말은 걸리지 않는다", () => {
  for (const text of [
    "차에 치였어요", "불러도 반응이 없어요", "소변을 못 봐요", "목에 뭐가 걸렸어요", "뒷다리를 못 써요", "까만 변을 봤어요", "토하려는데 안 나와요", "침대에서 떨어졌어요", "다른 개한테 물렸어요", "벌에 쏘이고 얼굴이 부었어요", "몸이 차가워요", "감전됐어요", "새끼가 안 나와요", "항문에서 실이 나와요", "건전지를 삼켰어요", "초코 과자를 먹었어요", "타이레놀을 먹었어요", "양파 먹고 토해요", "피가나요", "숨 고르게 못 쉬어요", "숨 고르기 힘들어해요", "혀 내민 상태로 보라색이에요", "혀를 내밀고 있는데 보라색이에요", "검은 변",
  ]) assert.equal(isUrgent(findLabel(text)), true, text);
  for (const text of [
    "초코를 안고 간식을 먹었어요", "개껌을 먹었어요", "숨바꼭질을 좋아해요", "커피색 푸들인데 사료를 먹었어요", "포도막염 약을 먹었어요", "포도 먹고 싶어요", "경기도 하남 산책길", "사료가 다 떨어졌어요", "양말 신은 사진", "배변패드에 오줌을 싸요", "산책하다 숨 고르는 사진", "혀 내민 사진 보라색 옷", "몸이 차가운 날 산책",
  ]) assert.equal(isUrgent(findLabel(text)), false, text);
});

test("적어 둔 알레르기와 같은 주제의 지난 답변을 알려 준다", () => {
  const pet = { name: "콩이", allergies: ["닭"] };
  assert.equal(allergyNote({ pet, topic: "food" }), "콩이는 닭 알레르기가 있다고 적어 두셨어요. 먹이기 전에 들어 있는지 확인해 주세요.");
  assert.match(allergyNote({ pet, topic: null }), /수의사에게 보낼 때/);
  assert.equal(allergyNote({ pet, topic: "vaccination" }), null);
  assert.equal(allergyNote({ pet: { ...pet, allergies: [] }, topic: "food" }), null);

  const past = { pet, topic: "skin", vetAnswer: "씻겨 주세요" };
  const others = [{ ...past, vetAnswer: null }, { ...past, pet: { ...pet, name: "보리" } }, { ...past, topic: null }];
  assert.equal(pastConsult({ pet, topic: "skin" }, [...others, past]), past);
  assert.equal(pastConsult({ pet, topic: null }, [...others, past]), undefined);
});

test("먼저 AI에게 묻고, 고른 대로 단골이나 모든 수의사에게 보낸다", async () => {
  const requests = serve();
  await askAi(question);
  await sendConsult(question, false);
  await sendConsult(question, true);
  await sendFollowUp("c1", "밥은 줘도 되나요?");
  const list = ["GET", "/api/consults"];
  assert.deepEqual(requests, [
    ["POST", "/api/consults", question],
    ["POST", "/api/consults/c1/send"], list,
    ["POST", "/api/consults/c1/send"], ["POST", "/api/consults/c1/open"], list,
    ["POST", "/api/consults/c1/follow-up", { question: "밥은 줘도 되나요?" }], list,
  ]);
});

test("다른 탭에서 새로 물어 지워진 상담은 다시 만들어 보내고, 다른 실패는 그대로 알린다", async () => {
  const requests = serve(404);
  await sendConsult(question, false);
  assert.deepEqual(requests.map(([method, url]) => `${method} ${url}`), ["POST /api/consults/c1/send", "POST /api/consults", "POST /api/consults/c1/send", "GET /api/consults"]);
  serve(409);
  await assert.rejects(sendConsult(question, false));
});

test("상담 중 말풍선은 고른 주제와 보낸 상담의 상태를 말한다", () => {
  assert.equal(consultTitle(null), "어디가\n걱정되세요?");
  assert.equal(consultTitle("skin"), "피부, 무엇이\n궁금하세요?");
  assert.equal(consultTitle("skin", "sent"), "수의사 답변을\n기다리고 있어요");
  assert.equal(consultTitle("skin", "answered"), "수의사 답변이\n왔어요");
});
