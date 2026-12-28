// 실행: node --test src/features/pet-agent/clothingVerdict.test.mjs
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
const { clothingVerdict } = await import("./clothingVerdict.ts");

const dog = { petId: "d", name: "콩이", neckCm: 20, chestCm: 31, backCm: 24 };
const ready = { status: "ready", dog, needsLogin: false };
const waiting = { status: "loading" };
const fit = { verdict: "fit", slackCm: 2 };
const item = {
  sizes: [{ sizeId: "m", neckCm: 22, chestCm: 33, backCm: 26 }], sizeMeasureType: "garment", isStretchy: false, soldOut: false,
  options: [{ sizeId: "m", stock: 1 }],
};
const judged = (verdict, more, part = fit) => ({
  status: "ready",
  verdict: { verdict, recommendedSizeId: null, closestSizeId: null, sizes: [{ sizeId: "m", sizeLabel: "M", verdict, neck: part, chest: part, back: part }], ...more },
});

test("프로필과 판정을 기다리거나 못 읽으면 추천하지 않고 상태를 알린다", () => {
  const cases = [
    [{ status: "loading" }, waiting, "status", undefined],
    [{ status: "failed" }, waiting, "alert", undefined],
    [{ status: "ready", dog: null, needsLogin: true }, waiting, undefined, "/login?next=/pet-agent"],
    [{ status: "ready", dog: null, needsLogin: false }, waiting, undefined, "/dog-profile"],
    [ready, waiting, "status", undefined],
    [ready, { status: "failed" }, "alert", undefined],
  ];
  for (const [profile, state, role, href] of cases) {
    const view = clothingVerdict(profile, state, item);
    assert.deepEqual([view.role, view.link?.href, view.badge, view.recommendedSizeId], [role, href, undefined, null]);
  }
});

test("맞으면 추천 사이즈를 골라 두고, 품절이면 주의로 알린다", () => {
  const state = judged("fit", { recommendedSizeId: "m" });
  const view = clothingVerdict(ready, state, item);
  assert.deepEqual([view.badge.text, view.recommendedSizeId, view.size], ["맞음", "m", { text: "M", needsCheck: false }]);
  const soldOut = clothingVerdict(ready, state, { ...item, soldOut: true });
  assert.deepEqual([soldOut.recommendedSizeId, soldOut.size.needsCheck], ["m", true]);
});

test("안 맞으면 가장 가까운 사이즈를 추천으로 쓰지 않는다", () => {
  const view = clothingVerdict(ready, judged("unfit", { closestSizeId: "m" }, { verdict: "unfit", slackCm: -3 }), item);
  assert.deepEqual([view.badge.text, view.recommendedSizeId, view.size.needsCheck], ["안 맞음", null, true]);
  assert.match(view.lines[0], /가슴이 3cm 작아요/);
});

test("아이 치수가 없으면 치수를 넣으라고 안내한다", () => {
  const view = clothingVerdict({ ...ready, dog: { ...dog, chestCm: null } }, judged("unknown", {}, { verdict: "unknown", slackCm: null }), item);
  assert.deepEqual([view.badge.text, view.link.text, view.recommendedSizeId], ["모름", "아이 치수 넣기", null]);
});
