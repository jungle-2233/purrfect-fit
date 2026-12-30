import assert from "node:assert/strict";
import test from "node:test";
import { centers, categories, pinGroups, placesFor, distanceLabel, mapLink } from "./places.ts";

test("GPS 없이 기준점에서 가까운 순으로 정렬하고 세 지역을 분리한다", () => {
  for (const [region, total, nearest] of [["성동구", 72, 171], ["성북구", 26, 45], ["강남구", 34, 219]]) {
    const results = placesFor(region, "all");
    assert.equal(results.length, total);
    assert.equal(results[0].meters, nearest);
    results.forEach((place, index) => {
      assert.equal(place.region, region);
      assert.ok(place.meters <= centers[region].radiusKm * 1000);
      assert.ok(!index || results[index - 1].meters <= place.meters);
      assert.ok(place.latitude > 37 && place.latitude < 38);
      assert.ok(place.longitude > 126 && place.longitude < 128);
    });
  }
});

test("겸업 업체는 미용과 호텔에 모두 나오고 전체 목록에는 한 번만 보인다", () => {
  assert.deepEqual(categories.map((c) => placesFor("성동구", c).length), [72, 16, 2, 56]);
  assert.deepEqual(categories.map((c) => placesFor("성북구", c).length), [26, 3, 1, 23]);
  assert.deepEqual(categories.map((c) => placesFor("강남구", c).length), [34, 12, 1, 22]);
  const salon = placesFor("성북구", "hotel")[0];
  assert.ok(placesFor("성북구", "grooming").some((p) => p.name === salon.name));
  assert.equal(placesFor("성북구", "all").filter((p) => p.address === salon.address && p.name === salon.name).length, 1);
});

test("길찾기 좌표는 위도·경도 순서이며 상호에 포함된 특수 문자를 인코딩한다", () => {
  const place = { ...placesFor("성북구", "all")[0], name: "A/B, C" };
  assert.equal(mapLink(place), "https://map.kakao.com/link/to/A%2FB%2C%20C,37.6034576,127.024541");
  assert.equal(distanceLabel(999), "999m");
  assert.equal(distanceLabel(1000), "1.0km");
});

test("같은 좌표는 한 묶음에 넣고 각 업체의 목록 번호를 유지한다", () => {
  const first = { latitude: 37.6, longitude: 127 };
  assert.deepEqual(pinGroups([first, { ...first, latitude: 37.61 }, { ...first }]), [[0, 2], [1]]);
  for (const region of Object.keys(centers)) {
    const places = placesFor(region, "all");
    const groups = pinGroups(places);
    assert.ok(groups.some((group) => group.length > 1));
    assert.deepEqual(groups.flat().sort((a, b) => a - b), places.map((_, i) => i));
    assert.ok(places.every((p) => p.categories.every((value) => ["grooming", "hotel", "hospital"].includes(value))));
  }
});
