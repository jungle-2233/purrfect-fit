import assert from "node:assert/strict";
import test from "node:test";
import { categories, placesFor, distanceLabel, mapLink } from "./places.ts";

test("GPS 없이 기준점에서 가까운 순으로 정렬하고 두 지역을 분리한다", () => {
  for (const [region, total] of [["성북구", 20], ["강남구", 23]]) {
    const results = placesFor(region, "전체");
    assert.equal(results.length, total);
    assert.equal(results[0].meters, 0);
    results.forEach((place, index) => {
      assert.equal(place.region, region);
      assert.ok(place.meters <= 1500);
      assert.ok(!index || results[index - 1].meters <= place.meters);
      assert.ok(place.latitude > 37 && place.latitude < 38);
      assert.ok(place.longitude > 126 && place.longitude < 128);
    });
  }
});

test("겸업 업체는 미용과 호텔에 모두 나오고 전체 목록에는 한 번만 보인다", () => {
  assert.deepEqual(categories.map((c) => placesFor("성북구", c).length), [20, 3, 2, 17]);
  assert.deepEqual(categories.map((c) => placesFor("강남구", c).length), [23, 9, 1, 14]);
  const salon = placesFor("성북구", "위탁호텔")[0];
  assert.ok(placesFor("성북구", "미용").some((p) => p.name === salon.name));
  assert.equal(placesFor("성북구", "전체").filter((p) => p.address === salon.address && p.name === salon.name).length, 1);
});

test("길찾기 좌표는 위도·경도 순서이며 상호에 포함된 특수 문자를 인코딩한다", () => {
  const place = { ...placesFor("성북구", "전체")[0], name: "A/B, C" };
  assert.equal(mapLink(place), "https://map.kakao.com/link/to/A%2FB%2C%20C,37.60916167,127.022785");
  assert.equal(distanceLabel(999), "999m");
  assert.equal(distanceLabel(1000), "1.0km");
});
