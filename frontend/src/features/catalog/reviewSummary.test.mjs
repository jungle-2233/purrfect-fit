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
const { answerCounts, countDogs } = await import("./reviewSummary.ts");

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
