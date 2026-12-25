// 실행: node --test src/features/catalog/ingredients.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { judge, splitIngredients } from "./ingredients.ts";

const chicken = { allergyStatus: "has", allergies: ["닭"] };
const statusOf = (raw, dog = chicken) => judge(raw, dog).verdict.status;

test("모두 읽었고 피할 원료가 없을 때만 '안전 확인'이다", () => {
  assert.deepEqual(judge("연어 70%, 고구마 20%, 완두콩 8%, 로즈마리 추출물 2%", chicken).verdict, { status: "safe", count: 4 });
  assert.equal(statusOf("연어(노르웨이산) 100%"), "safe");
});

test("이름이 다르거나 괄호 안에 있어도 같은 원료면 '포함'이고 맨 위에 온다", () => {
  for (const name of ["닭고기", "치킨 35%", "Chicken", "닭 고기", "육류(닭고기 50%, 오리)", "닭(국내산)"]) {
    const { verdict, rows } = judge(`고구마 55%, ${name}`, chicken);
    assert.equal(verdict.status, "has", name);
    assert.equal(rows[0].raw, name);
  }
  assert.equal(statusOf("치킨, 알수없는것"), "has");
  assert.equal(statusOf("닭고기, 상세페이지 참조"), "has");
  assert.equal(statusOf("연어", { allergyStatus: "has", allergies: ["닭", "salmon"] }), "has");
});

test("부위와 가공품도 같은 원료로 본다", () => {
  for (const name of ["닭 지방", "닭 간", "닭고기 분말 10%", "닭가슴살 육수", "육류(닭 껍질)", "Chicken Fat"]) {
    assert.equal(statusOf(`연어, ${name}`), "has", name);
  }
  assert.equal(statusOf("소 간, 연어 오일"), "safe");
  assert.equal(statusOf("연어 오일", { allergyStatus: "has", allergies: ["연어"] }), "has");
});

test("애매하거나 사전에 없는 이름이 하나라도 있으면 '안전'이라고 하지 않는다", () => {
  for (const name of ["가금류 분말", "육류", "동물성 지방", "닭새우", "글리세린", "계란", "연어 등", "기타"]) {
    const { verdict, rows } = judge(`감자 60%, ${name} 30%`, chicken);
    assert.equal(verdict.status, "check", name);
    assert.deepEqual(verdict.names, [name]);
    assert.equal(rows[0].mark, "check");
  }
});

test("원료를 못 읽으면 '안전'이 아니라 '미확인'이다", () => {
  for (const raw of [null, "", "  ", ",", "상세페이지 참조", "원료 별도 표기"]) {
    assert.deepEqual(judge(raw, chicken).verdict, { status: "check", reason: "unreadable", names: [] });
  }
  for (const raw of ["100%", "국내산"]) assert.equal(statusOf(raw), "check");
});

test("우리가 모르는 알레르기는 '안전'이라고 하지 않는다", () => {
  const poultry = { allergyStatus: "has", allergies: ["가금류"] };
  assert.deepEqual(judge("치킨", poultry).verdict, { status: "check", reason: "allergy", names: ["가금류"] });
  assert.equal(statusOf("가금류 30%", poultry), "has");
});

test("'아직 몰라요'와 '없어요'를 구분한다", () => {
  assert.equal(statusOf("연어", null), "unknownDog");
  assert.equal(statusOf("연어", { allergyStatus: "unknown", allergies: [] }), "unknownDog");
  assert.equal(statusOf("연어", { allergyStatus: "has", allergies: [" "] }), "unknownDog");
  assert.equal(statusOf("치킨", { allergyStatus: "none", allergies: [] }), "noAllergy");
});

test("괄호 안의 쉼표로는 나누지 않는다", () => {
  assert.deepEqual(splitIngredients("육류(닭, 오리) 50%, 감자"), ["육류(닭, 오리) 50%", "감자"]);
});
