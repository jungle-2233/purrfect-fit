import assert from "node:assert/strict";
import test from "node:test";
import { previousVenueRequest, resolvePlaceLocation, wantsPlaceSearch } from "./placeSearchLocation.ts";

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
  for (const message of ["우비 찾아줘", "호텔에서 입을 옷 추천해줘", "미용실에서 쓸 빗 찾아줘",
    "미용 가위 추천해줘", "호텔 말고 옷 추천해줘", "미용 받을 때 쓸 빗 찾아줘",
    "전체 미용할 때 쓸 가위 추천해줘"]) {
    assert.equal(wantsPlaceSearch(message), false, message);
  }
  assert.equal(wantsPlaceSearch("서울숲역 근처 미용실 찾아줘"), true);
  assert.equal(wantsPlaceSearch("내일 오후 2시", "미용실 추천해 줘"), true);
});

test("미용실이라는 단어 없이 미용 받을 업체나 가게를 찾는다", async () => {
  for (const message of ["서울숲역 근처에서 전체 미용 받을 수 있는 업체를 찾아줘",
    "서울숲역 근처 전체 미용을 해주는 가게 추천해줘", "서울숲역 근처 미용 되는 곳 찾아줘"]) {
    assert.equal(wantsPlaceSearch(message), true, message);
    assert.deepEqual(await resolvePlaceLocation(message, {
      ...deps,
      search: async query => query === "서울숲역" ? [station] : [],
    }), station, message);
  }
});

test("명시한 주소와 역명은 현재 위치보다 먼저 검색한다", async () => {
  for (const [message, query] of [
    ["서울숲역 근처 미용실 찾아줘", "서울숲역"],
    ["성수 근처 호텔 찾아줘", "성수"],
    ["성동구 왕십리로 84 주변 호텔", "성동구 왕십리로 84"],
    ["강남 미용실 찾아줘", "강남"],
    ["홍대 애견호텔 추천해줘", "홍대"],
    ["부산 호텔 찾아줘", "부산"],
  ]) {
    const searches = [];
    const result = await resolvePlaceLocation(message, {
      ...deps,
      search: async (value) => { searches.push(value); return [station]; },
      gps: () => assert.fail("명시한 지역을 사용해야 한다"),
    });
    assert.deepEqual(searches, [query], message);
    assert.deepEqual(result, station);
  }
});

test("일정만 답하면 앞에서 지정한 지역을 이어서 사용한다", async () => {
  const previous = previousVenueRequest([
    { role: "user", text: "서울숲역 근처 미용실을 찾아줘" },
    { role: "assistant", text: "날짜를 알려 주세요." },
    { role: "user", text: "내일" },
    { role: "assistant", text: "몇 시에 이용하시나요?" },
  ]);
  assert.equal(wantsPlaceSearch("오후 2시", previous), true);
  const result = await resolvePlaceLocation("내일 오후 2시요", {
    ...deps,
    search: async (value) => { assert.equal(value, "서울숲역"); return [station]; },
  }, previous);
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

test("장소로 해석하기 어려운 문장도 전송할 수 있다", async () => {
  for (const message of ["미용실 예약하려면 얼마야?", "활동 많은 강아지 호텔",
    "운동 좋아하는데 호텔 추천해줘", "가격이 괜찮으면 호텔 추천해줘"]) {
    assert.deepEqual(await resolvePlaceLocation(message, { ...deps, search: async () => [] }),
      { ...saved, label: "기본 배송지" }, message);
  }
  assert.equal(await resolvePlaceLocation("없는역 호텔", { ...deps, search: async () => [] }), undefined);
  assert.equal(await resolvePlaceLocation("중앙역 호텔", {
    ...deps,
    search: async () => [{ ...station, label: "중앙역" }, { ...saved, label: "중앙역" }],
  }), undefined);
});
