import test from "node:test";
import assert from "node:assert/strict";
import { withAllergy } from "./allergyInput.ts";

const latest = { petId: "dog", name: "콩이", weightKg: 4, allergyStatus: "unknown", allergies: [] };

test("다른 칸은 그대로 두고 알레르기만 바꾼다", () => {
  assert.deepEqual(withAllergy(latest, "has", ["닭"]), { ...latest, allergyStatus: "has", allergies: [{ code: null, name: "닭" }] });
});

test("‘있어요’에서 고른 원료는 ‘없어요’로 바꾸면 보내지 않는다", () => {
  assert.deepEqual(withAllergy(latest, "none", ["닭"]), { ...latest, allergyStatus: "none", allergies: [] });
});

test("그 사이 다른 곳에서 등록한 알레르기는 덮어쓰지 않는다", () => {
  const registered = { ...latest, allergyStatus: "has", allergies: [{ code: "beef", name: "소고기" }] };
  assert.equal(withAllergy(registered, "none", []), null);
});
