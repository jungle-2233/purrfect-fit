import assert from "node:assert/strict";
import test from "node:test";
import { resolvePlaceLocation, wantsPlaceSearch } from "./placeSearchLocation.ts";

const station = { latitude: 37.54365, longitude: 127.04469, label: "서울숲역" };
const saved = { latitude: 37.6, longitude: 127, label: "주소" };
const missing = async () => { throw new Error("위치 미확인"); };
const deps = {
  search: async () => [station],
  gps: missing,
  defaultAddress: async () => ({ address: "주소" }),
  geocode: async () => [saved],
  fallback: station,
};

test("일반 쇼핑에는 GPS를 요청하지 않고 업체 요청과 일정 후속 답변을 구분한다", () => {
  assert.equal(wantsPlaceSearch("우비 찾아줘"), false);
  assert.equal(wantsPlaceSearch("서울숲역 근처 미용실 찾아줘"), true);
  assert.equal(wantsPlaceSearch("내일 오후 2시", "미용실 추천해 줘"), true);
});

test("명시한 주소와 역명은 현재 위치보다 먼저 검색한다", async () => {
  for (const [message, query] of [
    ["서울숲역 근처 미용실 찾아줘", "서울숲역"],
    ["성수 근처 호텔 찾아줘", "성수"],
    ["성동구 왕십리로 84 주변 호텔", "성동구 왕십리로 84"],
  ]) {
    const result = await resolvePlaceLocation(message, {
      ...deps,
      search: async (value) => { assert.equal(value, query); return [station]; },
      gps: () => assert.fail("명시한 지역을 사용해야 한다"),
    });
    assert.deepEqual(result, station);
  }
});

test("일정만 답하면 앞에서 지정한 지역을 이어서 사용한다", async () => {
  const result = await resolvePlaceLocation("내일 오후 2시요", {
    ...deps,
    search: async (value) => { assert.equal(value, "서울숲역"); return [station]; },
  }, "서울숲역 근처 미용실을 찾아줘");
  assert.deepEqual(result, station);
});

test("지역이 없으면 현재 위치, 기본 배송지, 서울숲역 순으로 조회한다", async () => {
  const gps = { ...saved, label: "현재 위치" };
  assert.deepEqual(await resolvePlaceLocation("호텔 추천", { ...deps, gps: async () => gps }), gps);
  assert.deepEqual(await resolvePlaceLocation("호텔 추천", deps), { ...saved, label: "기본 배송지" });
  assert.deepEqual(
    await resolvePlaceLocation("호텔 추천", { ...deps, defaultAddress: async () => null }),
    station,
  );
});

test("명시한 위치가 모호하면 다른 위치로 바꾸지 않고 확인을 요청한다", async () => {
  await assert.rejects(resolvePlaceLocation("중앙역 호텔", {
    ...deps,
    search: async () => [{ ...station, label: "중앙역" }, { ...saved, label: "중앙역" }],
  }), /여러 곳/);
});
