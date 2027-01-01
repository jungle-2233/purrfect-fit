import assert from "node:assert/strict";
import test from "node:test";
import { matchesPlaceName, centers, pinGroups, distanceLabel, mapLink, nearbyPath, restoreSelection } from "./places.ts";

test("지역 좌표와 업종을 보내고 병원 필터는 병원 검색에만 적용한다", () => {
  assert.equal(nearbyPath(centers.성북구, "all", true, true), "/api/places?latitude=37.60339&longitude=127.02505");
  for (const category of ["hotel", "grooming"]) {
    assert.equal(nearbyPath(centers.강남구, category, true, true),
      "/api/places?latitude=37.50066&longitude=127.03643&category=" + category);
  }
  const moved = { latitude: 37.5451, longitude: 127.0423 };
  assert.equal(nearbyPath(moved, "hospital", true, true),
    "/api/hospitals?latitude=37.5451&longitude=127.0423&only24Hours=true&openNow=true");
  const hospitals = "/api/hospitals?latitude=37.60339&longitude=127.02505";
  assert.equal(nearbyPath(centers.성북구, "hospital"), hospitals);
  assert.equal(nearbyPath(centers.성북구, "hospital", true), hospitals + "&only24Hours=true");
  assert.equal(nearbyPath(centers.성북구, "hospital", false, true), hospitals + "&openNow=true");
  assert.equal(nearbyPath(centers.성북구, "hospital", true, true), hospitals + "&only24Hours=true&openNow=true");
});

test("서울숲역과 기존 두 역을 검색 기준점으로 제공한다", () => {
  assert.deepEqual(centers.성동구, { station: "서울숲역", latitude: 37.54365, longitude: 127.04469 });
  assert.equal(centers.성북구.station, "길음역");
  assert.equal(centers.강남구.station, "역삼역");
});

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

test("상세에서 복귀할 때 순서가 바뀌어도 같은 업체를 선택한다", () => {
  const results = [{ placeId: "new" }, { placeId: "hospital" }];
  assert.equal(restoreSelection(results, "hospital"), 1);
  assert.equal(restoreSelection(results.toReversed(), "hospital"), 0);
});

test("복귀 시 사라진 업체나 빈 목록은 다른 핀을 선택하지 않는다", () => {
  assert.equal(restoreSelection([{ placeId: "other" }], "gone"), null);
  assert.equal(restoreSelection([], "gone"), null);
  assert.equal(restoreSelection([{ placeId: "other" }]), null);
});

test("주변 업체명 검색은 띄어쓰기와 영문 대소문자를 무시하고 일부 이름으로 찾는다", () => {
  assert.equal(matchesPlaceName("포근 Salon 강남", "근salon"), true);
  assert.equal(matchesPlaceName("달밤 호텔", "달 밤"), true);
  assert.equal(matchesPlaceName("달밤 호텔", "미용"), false);
  assert.equal(matchesPlaceName("동물병원", ""), true);
});
