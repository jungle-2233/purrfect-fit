// 실행: node --test src/features/pet-agent/productConclusion.test.mjs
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
const { conversationSizeConclusion, defaultSizeId, legPoint, reviewPoint, sizeConclusion, snackConclusion, summaryPoints } = await import("./productConclusion.ts");

test("대화 상품 창은 서버 판정만 사용하고 이전 치수나 다른 사이즈를 확정하지 않는다", () => {
  const current = { verdict: "fit", recommendedSizeId: "m", closestSizeId: null, estimate: null,
    sizes: [size("m", "fit", 3, 1)] };
  const product = { ...item, options: [{ sizeId: "m", stock: 1 }] };
  assert.match(conversationSizeConclusion({ verdict: current }, product, dog, "m").points[0].text, /가슴 3cm/);
  assert.match(conversationSizeConclusion({ verdict: current, previousChest: true, chestCm: 40 }, product, dog, "m").title[1], /임시 판정/);
  assert.match(conversationSizeConclusion({ verdict: current }, product, dog, "l").title[1], /확인 필요/);
  assert.match(conversationSizeConclusion({}, product, dog, "m").title[1], /확인 필요/);
});

const dog = {
  petId: "d", name: "콩이", neckCm: 20, chestCm: 31, backCm: 24, allergyStatus: "has", allergies: ["닭"], unlistedAllergies: [],
  preferences: { like: [], dislike: ["다리 끼우는 옷"] },
};
const size = (id, verdict, chest, back) => ({
  sizeId: id, sizeLabel: id.toUpperCase(), verdict,
  neck: { verdict: "fit", slackCm: 1 }, chest: { verdict, slackCm: chest }, back: { verdict: "fit", slackCm: back },
});
const item = {
  productId: "p", name: "조끼", sizes: [{ sizeId: "s", chestCm: 33 }], sizeMeasureType: "garment", isStretchy: null, soldOut: false,
  options: [{ sizeId: "s", stock: 1 }, { sizeId: "m", stock: 1 }, { sizeId: "l", stock: 1 }],
};
const sizes = [size("s", "fit", 2, 1), size("m", "ambiguous", 7, 3), size("l", "unfit", 15, 6)];
const judged = (verdict, more) => ({ verdict, recommendedSizeId: null, closestSizeId: null, sizes, ...more });
const tones = ({ points }) => points.map(({ tone }) => tone);

test("추천 사이즈로 말하다가, 다른 사이즈를 고르면 그 사이즈의 판정으로 바뀐다", () => {
  const fit = judged("fit", { recommendedSizeId: "s" });
  const recommended = sizeConclusion(fit, item, dog, null);
  assert.deepEqual(recommended.title, ["콩이한테", "딱 맞아요"]);
  assert.equal(recommended.points[0].text, "가슴 2cm, 등 1cm 여유가 있어요");
  assert.match(recommended.note, /늘어나지 않는 옷/);
  assert.equal(sizeConclusion(fit, item, dog, "m").title[1], "맞는지 애매해요");
  const large = sizeConclusion(fit, item, dog, "l");
  assert.equal(large.title[1], "안 맞아요");
  assert.deepEqual(large.points, [{ tone: "warn", text: "가슴이 15cm 남아요", sub: "L 사이즈 기준" }]);
});

test("추천 사이즈나 애매한 옷의 가장 가까운 사이즈만 미리 골라 둔다", () => {
  assert.equal(defaultSizeId(judged("fit", { recommendedSizeId: "s" })), "s");
  assert.equal(defaultSizeId(judged("ambiguous", { closestSizeId: "m" })), "m");
  assert.equal(defaultSizeId(judged("unfit", { closestSizeId: "l" })), null);
  assert.equal(defaultSizeId(judged("unknown")), null);
});

test("하네스는 여유 대신 판매자가 안내한 몸 치수 범위로 말한다", () => {
  const range = (id, verdict) => ({ sizeId: id, sizeLabel: id.toUpperCase(), verdict, neck: { verdict, slackCm: null }, chest: { verdict: "fit", slackCm: null }, back: { verdict: "unknown", slackCm: null } });
  const harness = { ...item, category: "산책·외출", sizeMeasureType: "body" };
  const fit = judged("fit", { recommendedSizeId: "s", sizes: [range("s", "fit"), range("m", "unfit")] });
  assert.equal(sizeConclusion(fit, harness, dog, null).points[0].text, "목둘레·가슴둘레 치수가 판매자 권장 범위에 들어요.");
  assert.equal(sizeConclusion(fit, harness, dog, "m").points[0].text, "목둘레 치수가 판매자 권장 범위를 벗어나요.");
  const none = sizeConclusion(judged("unfit", { sizes: [range("m", "unfit")] }), harness, dog, null);
  assert.deepEqual([none.title[1], none.points[0].text], ["안 맞아요", "판매자 권장 범위에 맞는 사이즈가 없어요."]);
  const both = sizeConclusion(judged("unknown", { sizes: [range("s", "fit"), range("m", "fit")] }), harness, dog, null);
  assert.equal(both.title[1], "맞는 사이즈가 여러 개예요");
});

test("맞는 사이즈가 없거나, 모르거나, 품절이면 맞는다고만 하지 않는다", () => {
  const none = sizeConclusion(judged("unfit", { closestSizeId: "l" }), item, dog, null);
  assert.equal(none.title[1], "안 맞아요");
  assert.equal(none.points[0].sub, "그나마 가까운 L 사이즈 기준");
  const unknown = sizeConclusion(judged("unknown", { sizes: [] }), { ...item, sizes: [] }, dog, null);
  assert.equal(unknown.title[1], "맞는지 아직 몰라요");
  assert.match(unknown.points[0].text, /사이즈표가 없어요/);
  const soldOut = sizeConclusion(judged("fit", { recommendedSizeId: "s" }), { ...item, options: [{ sizeId: "s", stock: 0 }] }, dog, null);
  assert.deepEqual(tones(soldOut), ["good", "good", "warn"]);
});

test("치수로 추천했는지, 몸무게로 어림했는지 이유를 밝힌다", () => {
  const fit = judged("fit", { recommendedSizeId: "s" });
  assert.equal(sizeConclusion(fit, item, dog, null).points[1].text, "콩이 치수로 추천한 S 사이즈예요");
  const estimate = { basis: "weight", sizeIds: ["s", "m"], stage: null };
  const guessed = sizeConclusion(judged("unknown", { estimate }), item, dog, null);
  assert.deepEqual(guessed.title, ["콩이의", "예상 사이즈 S~M"]);
  assert.deepEqual(guessed.points, [{ tone: "warn", text: "몸무게로 어림한 예상 사이즈예요", sub: "가슴둘레를 재면 더 정확해요" }]);
});

test("권장 몸 치수에 맞거나 벗어난 부위를 상품 창에서 설명한다", () => {
  const body = (id, status) => ({ ...size(id, status, null, null),
    neck: { verdict: "unknown", slackCm: null }, back: { verdict: "unknown", slackCm: null } });
  const fit = judged("fit", { recommendedSizeId: "s", sizes: [body("s", "fit"), body("m", "unfit")] });
  const product = { ...item, sizeMeasureType: "body" };
  assert.match(sizeConclusion(fit, product, dog, null).points[0].text, /가슴둘레.*권장 범위/);
  assert.match(sizeConclusion(fit, product, dog, "m").points[0].text, /가슴둘레.*벗어나요/);
  const none = judged("unfit", { sizes: [body("m", "unfit")] });
  assert.match(sizeConclusion(none, product, dog, null).points[0].text, /권장 범위.*맞는 사이즈가 없어요/);
});

const snack = { productId: "p", rawIngredients: "연어 70%, 고구마(국산, 분말) 20%, 완두콩 10%" };
const answer = (verdict, more) => ({ verdict, reason: null, allergens: [], ingredients: [{ rawName: "닭 30%", verdict }], ...more });

test("간식은 안전할 때만 먹어도 된다고 하고, 가장 많이 든 원료를 알린다", () => {
  const safe = snackConclusion(answer("safe"), snack, dog);
  assert.deepEqual(safe.title, ["콩이가", "먹어도 돼요"]);
  assert.deepEqual(safe.points.map(({ text }) => text), ["닭이 없어요", "연어가 70%예요"]);
  assert.equal(safe.points[1].sub, "나머지는 고구마(국산, 분말), 완두콩");
  assert.equal(snackConclusion(answer("safe"), { ...snack, rawIngredients: "닭, 기타 원료 미기재" }, dog).points.length, 1);
  const has = snackConclusion(answer("has", { allergens: ["닭"] }), snack, dog);
  assert.deepEqual([has.title[1], ...tones(has)], ["먹으면 안 돼요", "warn"]);
  const unknown = snackConclusion(answer("unknown", { reason: "no_ingredients" }), snack, dog);
  assert.deepEqual([unknown.title[1], ...tones(unknown)], ["먹어도 되는지 몰라요", "warn"]);
});

test("후기 줄은 3마리부터 보여 주고, 나쁜 답이 많으면 주의로 바꾼다", () => {
  const fit = { withinCm: 2, dogCount: 8, sizeLabel: "S", sizeDogCount: 7, justRightDogCount: 5, smallDogCount: 1, largeDogCount: 0 };
  const state = (summary) => ({ status: "ready", totalCount: 1, ratingAverage: 5, reviews: [], summary: { stage: "weight", sampleCount: 8, sourceReviewIds: [], counts: {}, closeFit: null, ...summary } });
  const good = reviewPoint(state({ closeFit: fit }), true);
  assert.deepEqual([good.tone, good.text], ["good", "비슷한 아이 8마리 중 7마리가 S 사이즈를 입어요"]);
  assert.match(good.sub, /작았어요 1마리/);
  assert.equal(reviewPoint(state({ closeFit: { ...fit, smallDogCount: 6 } }), true).tone, "warn");
  assert.equal(reviewPoint(state({ closeFit: { ...fit, dogCount: 2 } }), true), null);
  assert.equal(reviewPoint(state({ counts: { appetite: { well: 6, none: 1 } } }), false).text, "비슷한 아이 7마리 중 6마리가 잘 먹었어요");
  assert.equal(reviewPoint(state({ counts: { appetite: { well: 2 } } }), false), null);
  assert.equal(reviewPoint({ status: "failed" }, true), null);
});

test("사이즈표가 없는 옷은 만족도로 말하고, 저장된 AI 요약은 좋은 점과 아쉬운 점을 한 줄씩 보여 준다", () => {
  const state = (summary) => ({ status: "ready", reviews: [{ source: "example" }], summary: { stage: "weight", counts: { satisfaction: { good: 6, bad: 2, ok: 2 } }, closeFit: null, pros: null, cons: null, ...summary } });
  assert.equal(reviewPoint(state(), true).text, "비슷한 아이 10마리 중 6마리가 마음에 들어 했어요");
  const sentence = (text) => ({ text, reviewIds: ["a", "b"] });
  const points = summaryPoints(state({ pros: [sentence("따뜻해요."), sentence("가벼워요.")], cons: [sentence("목이 두꺼워요.")] }));
  assert.deepEqual(points.map(({ tone, text }) => [tone, text]), [["good", "따뜻해요."], ["warn", "목이 두꺼워요."]]);
  assert.match(points[0].sub, /후기 2개를 AI가 요약했어요 · 예시 후기/);
  assert.deepEqual(summaryPoints(state()), []);
  assert.deepEqual(summaryPoints({ status: "failed" }), []);
});

test("다리를 끼우는 옷은 싫어하는 아이에게만 주의로 알린다", () => {
  assert.equal(legPoint(["다리 끼움 없음"], dog).tone, "good");
  assert.equal(legPoint(["leg_insertion"], dog).tone, "warn");
  assert.equal(legPoint(["leg_insertion"], null).tone, "good");
  assert.equal(legPoint(["방한"], dog), null);
});
