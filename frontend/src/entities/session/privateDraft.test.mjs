// 실행: node --test src/entities/session/privateDraft.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { clearPrivateDrafts, PRIVATE_DRAFT } from "./privateDraft.ts";

test("로그아웃하면 쓰던 글만 모두 지우고 다른 값은 남긴다", () => {
  const storage = { [`${PRIVATE_DRAFT}a`]: "글", [`${PRIVATE_DRAFT}b`]: "글", other: "남김" };
  Object.defineProperty(storage, "removeItem", { value: (key) => delete storage[key] });
  clearPrivateDrafts(storage);
  assert.deepEqual(Object.keys(storage), ["other"]);
});
