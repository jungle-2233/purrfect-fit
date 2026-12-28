// 실행: node --test src/features/catalog/reviewSummary.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/")) return next(new URL(`${name.slice(2)}.ts`, src).href, context);
    return next(/^\.\.?\/[^.]*$/.test(name) ? `${name}.ts` : name, context);
  },
});
const { afterEatingCounts, answerCounts, closeFitText, conflictTexts, countDogs, countRows, stageText } = await import("./reviewSummary.ts");

const review = (reviewId, petId, answers) => ({ reviewId, petId, answers });

test("같은 아이의 후기는 한 마리로, 아이를 모르는 후기는 하나씩 센다", () => {
  assert.equal(countDogs([review("1", "a", null), review("2", "a", null), review("3", null, null), review("4", null, null)]), 3);
});

test("첫 질문의 답별 마리 수를 세고, 답이 없으면 null이다", () => {
  const reviews = [
    review("1", "a", { size: "just_right", comfort: "awkward" }),
    review("2", "a", { size: "just_right", comfort: "comfortable" }),
    review("3", "b", { size: "small", comfort: "comfortable" }),
    review("4", null, null), // 모아 온 후기는 고른 답이 없다
  ];
  assert.deepEqual(answerCounts(reviews), [
    { label: "작았어요", count: 1 },
    { label: "딱 맞았어요", count: 1 },
    { label: "컸어요", count: 0 },
  ]);
  assert.deepEqual(answerCounts([review("5", "c", { appetite: "well", after_eating: "fine" })])?.[0], { label: "잘 먹었어요", count: 1 });
  assert.equal(answerCounts([review("4", null, null)]), null);
});

test("서버가 센 답별 마리 수를 첫 질문의 화면 문구로 바꾼다", () => {
  assert.deepEqual(countRows({ comfort: { awkward: 2 }, size: { just_right: 4, small: 1 } }), [
    { label: "작았어요", count: 1 },
    { label: "딱 맞았어요", count: 4 },
    { label: "컸어요", count: 0 },
  ]);
  assert.equal(countRows({}), null);
});

test("먹은 뒤 답은 받은 후기 전체로 세고, 같은 아이는 한 번만 센다", () => {
  const fine = { appetite: "well", after_eating: "fine" };
  const counts = afterEatingCounts([review("1", "a", fine), review("2", "a", fine), review("3", null, { ...fine, after_eating: "upset" }), review("4", null, null)]);
  assert.deepEqual(counts, [{ label: "괜찮았어요", count: 1 }, { label: "탈이 났어요", count: 1 }, { label: "잘 모르겠어요", count: 0 }]);
  assert.equal(afterEatingCounts([review("1", "a", { size: "small" })]), null);
});

test("묶은 단계와 가슴둘레가 가까운 아이의 사이즈를 문장으로 말한다", () => {
  assert.equal(stageText("breed_weight_chest"), "견종·몸무게·가슴둘레가 비슷한");
  const fit = { withinCm: 2, dogCount: 5, sizeLabel: "S", sizeDogCount: 4, justRightDogCount: 3, smallDogCount: 0, largeDogCount: 0 };
  assert.equal(closeFitText("콩이", fit), '콩이와 가슴둘레가 2cm 이내인 아이 5마리 중 4마리가 S 사이즈를 샀어요. 그중 3마리가 "딱 맞았어요"라고 답했어요.');
  assert.equal(closeFitText("보람", { ...fit, justRightDogCount: 0 }), "보람과 가슴둘레가 2cm 이내인 아이 5마리 중 4마리가 S 사이즈를 샀어요.");
  // 모두 S를 샀어도 작았다는 답이 있으면 함께 말한다.
  assert.equal(closeFitText("콩이", { ...fit, justRightDogCount: 0, smallDogCount: 4 }), '콩이와 가슴둘레가 2cm 이내인 아이 5마리 중 4마리가 S 사이즈를 샀어요. 그중 4마리가 "작았어요"라고 답했어요.');
  assert.equal(closeFitText("콩이", { ...fit, justRightDogCount: 2, smallDogCount: 1, largeDogCount: 1 }), '콩이와 가슴둘레가 2cm 이내인 아이 5마리 중 4마리가 S 사이즈를 샀어요. 그중 2마리는 "딱 맞았어요", 1마리는 "작았어요", 1마리는 "컸어요"라고 답했어요.');
});

test("고른 답과 다르게 쓴 말을 그대로 보여 주고 모르는 답은 뺀다", () => {
  const conflict = { reviewId: "a", aspect: "size", answer: "just_right", value: "small", quote: "가슴이 껴요" };
  assert.deepEqual(conflictTexts([conflict, { ...conflict, answer: "fit" }, { ...conflict, aspect: "color" }]), [
    { reviewId: "a", text: '"딱 맞았어요"를 고른 후기에 "가슴이 껴요"라는 말도 있어요.' },
  ]);
});
