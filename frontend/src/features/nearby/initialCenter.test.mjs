import test from "node:test";
import assert from "node:assert/strict";
import { initialCenter } from "./initialCenter.ts";

const fail = async () => { throw new Error("unavailable"); };
const point = { latitude: 37, longitude: 127, label: "원본 주소" };
const read = async () => ({ address: "서울시 예시로 10" });
const active = () => true;

test("GPS 우선, 미로그인 시 배송지 조회 생략", async () => {
  let reads = 0;
  assert.equal(await initialCenter(async () => point, () => reads++, fail, active), point);
  assert.equal(reads, 0);
  assert.equal(await initialCenter(fail, undefined, fail, active), undefined);
});

test("GPS 실패 시 기본주소를 검색하고 원문 대신 기본 배송지로 표시", async () => {
  const result = await initialCenter(fail, read, async query => {
    assert.equal(query, "서울시 예시로 10");
    return [point];
  }, active);
  assert.deepEqual(result, { ...point, label: "기본 배송지" });
});

test("배송지 미등록, 조회 오류, 검색 실패, 빈 결과는 초기 중심 유지", async () => {
  for (const [load, search] of [[async () => null, fail], [fail, fail], [read, fail], [read, async () => []]]) {
    assert.equal(await initialCenter(fail, load, search, active), undefined);
  }
});

test("직접 위치를 선택한 뒤 도착한 좌표는 무시", async () => {
  let current = true;
  const search = async () => { current = false; return [point]; };
  assert.equal(await initialCenter(fail, read, search, () => current), undefined);
});
