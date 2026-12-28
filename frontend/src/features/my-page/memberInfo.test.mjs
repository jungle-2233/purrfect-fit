// 실행: node --test src/features/my-page/memberInfo.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { changedInfo, nameError, passwordErrors } from "./memberInfo.ts";

const saved = { userId: "u", email: "a@b.c", displayName: "조은", marketingOptIn: false, activePetId: null };

test("이름은 공백을 빼고 1~60자다", () => {
  assert.ok(nameError("   "));
  assert.ok(nameError("가".repeat(61)));
  assert.equal(nameError(` ${"가".repeat(60)} `), undefined);
  assert.equal(nameError("🐶".repeat(60)), undefined);
});

test("바뀐 값만 보낸다", () => {
  assert.deepEqual(changedInfo(saved, " 조은 ", false), {});
  assert.deepEqual(changedInfo(saved, " 실버 ", false), { displayName: "실버" });
  assert.deepEqual(changedInfo(saved, "조은", true), { marketingOptIn: true });
});

test("새 비밀번호는 8~128자이고, 지금과 다르고, 확인 칸과 같아야 한다", () => {
  const wrong = (current, next, confirm = next) => Object.keys(passwordErrors({ current, next, confirm }));
  assert.deepEqual(wrong("oldpass12", "newpass12"), []);
  assert.deepEqual(wrong("", "newpass12"), ["current"]);
  assert.deepEqual(wrong("oldpass12", "short12"), ["next"]);
  assert.deepEqual(wrong("oldpass12", "a".repeat(129)), ["next"]);
  assert.deepEqual(wrong("oldpass12", "oldpass12"), ["next"]);
  assert.deepEqual(wrong("oldpass12", "newpass12", "newpass13"), ["confirm"]);
});
