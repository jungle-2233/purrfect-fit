// 실행: node --test src/features/catalog/missingMeasures.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../../", import.meta.url);
registerHooks({
  resolve: (name, context, next) => next(name.startsWith("@/") ? new URL(`${name.slice(2)}.ts`, src).href : name, context),
});
const { readMeasures } = await import("./missingMeasures.ts");

const parts = [{ cm: "chestCm", full: "가슴둘레" }, { cm: "backCm", full: "등 길이" }];

test("적은 치수만 저장하고 빈칸은 모르는 채로 둔다", () => {
  assert.deepEqual(readMeasures({ chestCm: " 38.5 ", backCm: " " }, parts), { errors: {}, measures: { chestCm: 38.5 } });
});

test("숫자가 아니거나 0 이하면 다시 입력하라고 한다", () => {
  for (const chestCm of ["0", "-3", "abc", "38cm", "1e3"]) {
    const { errors, measures } = readMeasures({ chestCm, backCm: "24" }, parts);
    assert.equal(errors.chestCm, "가슴둘레는 0보다 큰 숫자로 입력해 주세요.", chestCm);
    assert.equal(measures.chestCm, undefined);
  }
});

test("모두 비어 있으면 하나 이상 넣으라고 한다", () => {
  assert.deepEqual(readMeasures({}, parts).errors, { chestCm: "치수를 하나 이상 입력해 주세요." });
});
