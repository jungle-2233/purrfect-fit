import test from "node:test";
import assert from "node:assert/strict";
import { clothingDetail } from "./clothingDetail.ts";

const item = { tags: [], sizes: [], options: [], price: 32900, rawMaterials: null };

test("사이즈표 순서를 유지하고 조절 범위와 누락값을 구분한다", () => {
  const sizes = [{ sizeLabel: "M", neckCm: null, chestMinCm: 38, chestCm: 41, backCm: 31 }];
  const result = clothingDetail({ ...item, sizes, options: [{name: "M"}, {name: "L"}] });
  assert.deepEqual(result.sizes, [
    { name: "M", measurement: "목 확인 필요 / 가슴 38~41cm / 등 31cm" },
    { name: "L", measurement: "확인 필요" },
  ]);
});

test("치수표가 없을 때 사이즈 옵션만 보여주고 소재를 추측하지 않는다", () => {
  const result = clothingDetail({ ...item, options: [{ name: "기본" }, { name: "XL" }] });
  assert.deepEqual(result.sizes, [{ name: "XL", measurement: "확인 필요" }]);
  assert.equal(result.material, "확인 필요");
});

test("하네스 분류는 호환 근거가 아니며 영문과 한글 태그를 중복 표시하지 않는다", () => {
  const result = clothingDetail({ ...item, tags: ["하네스", "harness"] });
  assert.equal(result.harness, "확인 필요");
  assert.equal(result.wearing, "확인 필요");
  const known = clothingDetail({ ...item, tags: ["하네스 호환", "등판 지퍼", "back_zipper"] });
  assert.equal(known.harness, "호환");
  assert.equal(known.wearing, "등판 지퍼");
});
