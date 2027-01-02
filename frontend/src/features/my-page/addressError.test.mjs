import assert from "node:assert/strict";
import test from "node:test";
import { addressError } from "./addressError.ts";

test("저장 요청의 입력 오류에만 입력값 확인을 안내한다", () => {
  const invalid = { status: 422, message: "" };
  assert.match(addressError("save", invalid), /휴대폰/);
  assert.match(addressError("delete", invalid), /삭제하지 못했어요/);
  assert.match(addressError("default"), /기본 배송지를 변경하지 못했어요/);
  assert.match(addressError("save"), /저장하지 못했어요/);
});

test("계정 전환과 등록 한도, 사라진 배송지를 구분한다", () => {
  assert.match(addressError("default", { status: 409, message: "로그인 계정이 변경되었습니다." }), /계정/);
  assert.match(addressError("save", { status: 409, message: "배송지는 최대 10개까지 등록할 수 있습니다." }), /10개/);
  assert.match(addressError("delete", { status: 404, message: "" }), /새로고침/);
});
