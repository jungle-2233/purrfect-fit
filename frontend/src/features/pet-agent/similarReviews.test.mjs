// 실행: node --test src/features/pet-agent/similarReviews.test.mjs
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
const { similarReviews } = await import("./similarReviews.ts");

const dog = { name: "콩이", weightKg: 4 };
const closeFit = { withinCm: 2, dogCount: 5, sizeLabel: "S", sizeDogCount: 4, justRightDogCount: 0, smallDogCount: 4, largeDogCount: 0 };
const ready = (summary, source = "form") => ({
  status: "ready", totalCount: 1, ratingAverage: null, reviews: [{ source }],
  summary: summary && { stage: null, sampleCount: 0, sourceReviewIds: [], counts: {}, closeFit: null, ...summary },
});

test("비슷한 아이가 모이면 마리 수와 답을 보여 준다", () => {
  const view = similarReviews(dog, ready({ stage: "breed_weight", sampleCount: 5, counts: { size: { just_right: 4, small: 1 } }, closeFit }, "example"));
  assert.equal(view.title, "콩이와 견종·몸무게가 비슷한 5마리의 답");
  assert.deepEqual(view.rows.map(({ count }) => count), [1, 4, 0]);
  assert.match(view.closeFit, /4마리가 "작았어요"/);
  assert.equal(view.hasExample, true);
});

test("3마리가 안 되거나 몸무게를 모르면 답을 세지 않고 이유를 알린다", () => {
  const few = similarReviews(dog, ready({ sampleCount: 2, closeFit }));
  assert.match(few.title, /아직 3마리가 안 돼요/);
  assert.deepEqual([few.rows, few.hasExample], [[], false]);
  assert.ok(few.closeFit); // 가슴둘레가 가까운 아이는 따로 세므로 그대로 보여 준다
  assert.match(similarReviews({ ...dog, weightKg: null }, ready({})).title, /몸무게를 넣으면/);
});

test("후기가 없는 것과 요약을 못 받은 것을 구분한다", () => {
  assert.equal(similarReviews(dog, { ...ready(null), totalCount: 0 }).title, "아직 등록된 후기가 없어요.");
  assert.equal(similarReviews(dog, ready(null)).role, "alert");
  assert.equal(similarReviews(dog, { status: "failed" }).role, "alert");
  assert.equal(similarReviews(dog, { status: "loading" }).role, "status");
  assert.match(similarReviews(dog, ready({ stage: "weight", sampleCount: 3 })).title, /고른 답은 아직 없어요/);
});
