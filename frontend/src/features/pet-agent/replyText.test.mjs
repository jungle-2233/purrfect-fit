import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name === "@/lib/quotePrefill" ? new URL("../../lib/quotePrefill.ts", import.meta.url).href : name, context);
  },
});
const { replyQuoteHref, splitReply } = await import("./replyText.ts");
hooks.deregister();

const shown = (reply) => splitReply(reply).text.map(({ text, isKey }) => (isKey ? `**${text}**` : text));

test("업체 견적 링크는 후보 설명 바로 뒤에서 기존 미용·호텔 견적 주소로 연결된다", () => {
  const quote = "/nearby/d6aa1fc3-7a39-5510-8225-64e8f3d557a7/quote";
  const { text } = splitReply(
    `미용 업체\n미용실 · 200m\n[견적 확인](${quote})\n호텔 업체\n호텔 · 300m\n[견적 확인](${quote}?service=hotel)`,
  );
  assert.equal(text[1].text, "미용실 · 200m");
  assert.equal(replyQuoteHref(text[2].text), quote);
  assert.equal(text[4].text, "호텔 · 300m");
  assert.equal(replyQuoteHref(text[5].text), `${quote}?service=hotel`);
  assert.equal(replyQuoteHref(`[견적 확인](https://example.com${quote})`), undefined);
  assert.equal(replyQuoteHref(`[견적 확인](${quote}?service=hotel&petId=123)`), undefined);
  const withSchedule = `${quote}?petId=d6aa1fc3-7a39-5510-8225-64e8f3d557a7&startAt=2027-01-04T14%3A00%3A00%2B09%3A00`;
  assert.equal(replyQuoteHref(`[견적 확인](${withSchedule})`), withSchedule);
  assert.equal(replyQuoteHref(`[견적 확인](${quote}?service=hotel&service=hotel)`), undefined);
  assert.equal(replyQuoteHref(`[견적 확인](${quote}?next=https%3A%2F%2Fexample.com)`), undefined);
});

test("질문이 없으면 첫 문장만 굵게 보여 준다", () => {
  assert.deepEqual(shown("무스탕 패딩을 추천해요.\n안감이 보송해요. 여유는 1.5cm예요."),
    ["**무스탕 패딩을 추천해요.**", "안감이 보송해요. 여유는 1.5cm예요."]);
  assert.deepEqual(shown("추천을 보류할게요. 치수가 없어요."), ["**추천을 보류할게요.**", "치수가 없어요."]);
  assert.deepEqual(shown(""), []);
});

test("품목 안내는 그대로 남기고 본문이 있으면 본문을 강조한다", () => {
  const guidance = "먼저 살펴볼 품목: 하네스(소형), 물그릇.";
  assert.deepEqual(shown(guidance), [`**${guidance}**`]);
  assert.deepEqual(shown(`${guidance}\n물그릇을 챙겨 주세요. 접어서 넣을 수 있어요.`),
    [guidance, "**물그릇을 챙겨 주세요.**", "접어서 넣을 수 있어요."]);
});

test("질문이 있으면 순서를 지키고 마지막 질문만 굵게 보여 준다", () => {
  assert.deepEqual(shown("체중이 달라졌다고 하셔서요. 지금 가슴둘레를 재면 몇 cm인가요?"),
    ["체중이 달라졌다고 하셔서요.", "**지금 가슴둘레를 재면 몇 cm인가요?**"]);
  assert.deepEqual(shown("닭 제외 조건을 반영했어요. A를 B로 바꿀까요? 9,000원 → 8,000원"),
    ["닭 제외 조건을 반영했어요.", "**A를 B로 바꿀까요?**", "9,000원 → 8,000원"]);
  assert.deepEqual(shown("간식을 골랐어요.\n닭이 없어요.\n가슴둘레는요?"), ["간식을 골랐어요.", "닭이 없어요.", "**가슴둘레는요?**"]);
});

test("비교와 제외 줄만 항목으로 나누고 형식이 다른 줄은 글로 남긴다", () => {
  const reply = splitReply("패딩이 나아요.\n비교 | 패딩 | 버클로 채워요.\n제외|후리스|목둘레가 6cm 남아요.\n제외 | 이유 없음");
  assert.deepEqual(reply.compared, [{ name: "패딩", note: "버클로 채워요." }]);
  assert.deepEqual(reply.passed, [{ name: "후리스", note: "목둘레가 6cm 남아요." }]);
  assert.deepEqual(reply.text.map(({ text }) => text), ["패딩이 나아요.", "제외 | 이유 없음"]);
});
