import assert from "node:assert/strict";
import test from "node:test";
import { pinGroups, distanceLabel, mapLink } from "./places.ts";

test("길찾기는 상호를 인코딩하고 위도, 경도 순서를 유지한다", () => {
  const place = { name: "A/B, C", latitude: 37.6034576, longitude: 127.024541 };
  assert.equal(mapLink(place), "https://map.kakao.com/link/to/A%2FB%2C%20C,37.6034576,127.024541");
  assert.equal(distanceLabel(999), "999m");
  assert.equal(distanceLabel(1000), "1.0km");
});

test("같은 좌표에 업체가 여러 곳 있어도 각 목록 번호를 유지한다", () => {
  const first = { latitude: 37.6, longitude: 127 };
  assert.deepEqual(pinGroups([first, { ...first, latitude: 37.61 }, { ...first }]), [[0, 2], [1]]);
});
